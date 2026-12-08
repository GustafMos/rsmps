"""Compare ONNX variants of the animal pose model on COCO val2017 animals (no keypoint labels: agreement with fp32).

Usage: python eval_variants.py --src artifact/animal-pose-vits14.onnx --out scripts/animal-pose/work/variants
Writes <out>/*.onnx, scripts/animal-pose/published/variants_eval.md and <out>/best_int8.txt.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import sys
import time
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import train as T  # noqa: E402  (no torch needed at import time)

IMG, K = T.IMG, T.K


def log(*a):
    print(*a, flush=True)


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


# ---------------------------------------------------------------- variants
def make_w16(src, dst, min_elems=1024):
    import onnx
    from onnx import TensorProto, helper, numpy_helper

    m = onnx.load(src)
    keep, new_nodes, n = [], [], 0
    for init in m.graph.initializer:
        if init.data_type == TensorProto.FLOAT and int(np.prod(init.dims)) >= min_elems:
            arr = numpy_helper.to_array(init)
            h = numpy_helper.from_array(arr.astype(np.float16), init.name + "__f16")
            keep.append(h)
            new_nodes.append(helper.make_node("Cast", [h.name], [init.name], to=TensorProto.FLOAT,
                                              name="w16cast_" + str(n)))
            n += 1
        else:
            keep.append(init)
    del m.graph.initializer[:]
    m.graph.initializer.extend(keep)
    old = list(m.graph.node)
    del m.graph.node[:]
    m.graph.node.extend(new_nodes + old)
    onnx.save(m, dst)
    log(f"w16: converted {n} initializers")


def list_ops(src):
    import onnx
    m = onnx.load(src)
    ops = {}
    for nd in m.graph.node:
        ops[nd.op_type] = ops.get(nd.op_type, 0) + 1
    return ops


def build_variants(src, out):
    from onnxruntime.quantization import QuantType, quantize_dynamic

    out.mkdir(parents=True, exist_ok=True)
    log("ops in fp32 graph:", list_ops(src))
    V = {"fp32": Path(src)}

    def attempt(name, fn):
        p = out / f"animal-pose-vits14-{name}.onnx"
        try:
            fn(p)
            V[name] = p
            log(f"built {name}: {p.stat().st_size} bytes")
        except Exception as e:  # noqa
            log(f"FAILED to build {name}: {type(e).__name__}: {e}")

    attempt("w16", lambda p: make_w16(src, str(p)))
    attempt("int8", lambda p: quantize_dynamic(src, str(p), weight_type=QuantType.QInt8))
    attempt("int8pc", lambda p: quantize_dynamic(src, str(p), weight_type=QuantType.QInt8, per_channel=True))
    attempt("int8pc-rr", lambda p: quantize_dynamic(src, str(p), weight_type=QuantType.QInt8, per_channel=True,
                                                    reduce_range=True))
    attempt("int8pc-mm", lambda p: quantize_dynamic(src, str(p), weight_type=QuantType.QInt8, per_channel=True,
                                                    op_types_to_quantize=["MatMul", "Gemm"]))
    return V


# ---------------------------------------------------------------- data
ANIMALS = ["cat", "dog", "horse", "sheep", "cow", "elephant", "bear", "zebra", "giraffe"]
ANN_URL = "http://images.cocodataset.org/annotations/annotations_trainval2017.zip"
IMG_URL = "http://images.cocodataset.org/val2017/"
FLIP_PAIRS = [(0, 1), (5, 8), (6, 9), (7, 10), (11, 14), (12, 15), (13, 16)]
FLIP = list(range(K))
for _a, _b in FLIP_PAIRS:
    FLIP[_a], FLIP[_b] = _b, _a


def fetch(url, dst, tries=4):
    for t in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                data = r.read()
            Path(dst).write_bytes(data)
            return True
        except Exception as e:  # noqa
            log(f"fetch retry {t} {url}: {e}")
            time.sleep(2 + 3 * t)
    return False


def load_items(work, max_animals):
    work.mkdir(parents=True, exist_ok=True)
    jp = work / "instances_val2017.json"
    if not jp.exists():
        zp = work / "annotations_trainval2017.zip"
        log("downloading COCO annotations ...")
        if not fetch(ANN_URL, zp):
            sys.exit("could not download COCO annotations")
        with zipfile.ZipFile(zp) as z:
            jp.write_bytes(z.read("annotations/instances_val2017.json"))
    js = json.loads(jp.read_text())
    cats = {c["id"]: c["name"] for c in js["categories"] if c["name"] in ANIMALS}
    imgs = {im["id"]: im for im in js["images"]}
    items = []
    for a in js["annotations"]:
        if a["category_id"] in cats and not a.get("iscrowd", 0) and max(a["bbox"][2:]) >= 64:
            items.append({"id": a["id"], "image_id": a["image_id"], "bbox": [float(v) for v in a["bbox"]],
                          "cat": cats[a["category_id"]], "file": imgs[a["image_id"]]["file_name"]})
    log(f"COCO val2017: {len(items)} animal boxes >= 64 px, not crowd")
    if max_animals and len(items) > max_animals:
        idx = np.random.RandomState(0).permutation(len(items))[:max_animals]
        items = [items[i] for i in sorted(idx)]
    imgdir = work / "val2017"
    imgdir.mkdir(exist_ok=True)
    files = sorted({it["file"] for it in items})
    need = [f for f in files if not (imgdir / f).exists()]
    log(f"fetching {len(need)} images ({len(files)} needed)")
    with ThreadPoolExecutor(8) as ex:
        list(ex.map(lambda f: fetch(IMG_URL + f, imgdir / f), need))
    items = [it for it in items if (imgdir / it["file"]).exists()]
    log(f"{len(items)} animals with images; per class: " +
        ", ".join(f"{c}={sum(1 for i in items if i['cat'] == c)}" for c in ANIMALS))
    return items, imgdir


def prep(x_u8):
    x = (x_u8.astype(np.float32) / 255.0 - T.MEAN) / T.STD
    return np.ascontiguousarray(x.transpose(0, 3, 1, 2))


def make_crops(imgdir, items, boxes):
    """boxes: list of [x,y,w,h]; train.py crop (scale 1, no rotation/shift/flip)."""
    from PIL import Image
    crops = np.zeros((len(items), IMG, IMG, 3), np.uint8)
    Ms = np.zeros((len(items), 2, 3))
    cache_f, img = None, None
    for i in sorted(range(len(items)), key=lambda i: items[i]["file"]):
        if items[i]["file"] != cache_f:
            img = Image.open(imgdir / items[i]["file"]).convert("RGB")
            cache_f = items[i]["file"]
        M = T.crop_matrix(list(boxes[i]), 1.0, 0.0, (0.0, 0.0), False)
        crops[i] = np.asarray(T.warp(img, M))
        Ms[i] = M
    return crops, Ms


# ---------------------------------------------------------------- eval
def session(path, threads=None):
    import onnxruntime as ort
    so = ort.SessionOptions()
    if threads:
        so.intra_op_num_threads = threads
        so.inter_op_num_threads = 1
    return ort.InferenceSession(str(path), so, providers=["CPUExecutionProvider"])


def run_heatmaps(sess, crops, flip=False):
    name = sess.get_inputs()[0].name
    out = []
    for i in range(len(crops)):
        x = prep(crops[i:i + 1])
        h = sess.run(None, {name: x})[0]
        if flip:
            hf = sess.run(None, {name: np.ascontiguousarray(x[..., ::-1])})[0]
            hf = hf[:, FLIP][..., ::-1]  # swap left/right channels, mirror back
            h = (h + hf) / 2
        out.append(h[0])
    return np.stack(out)


def predict(hm, Ms):
    pred, conf = T.decode(hm)
    return T.to_original(pred, Ms), conf


def agree(po, ref_po, ref_conf, unit, cats, keep=None):
    """Distance to fp32 keypoints in units of `unit` (box longer side), only where fp32 conf >= 0.3."""
    v = ref_conf >= 0.3
    if keep is not None:
        v = v & keep[:, None]
    rel = np.linalg.norm(po - ref_po, axis=-1) / unit[:, None]
    cn = np.array(cats)
    res = {}
    for g, m in (("all", np.ones(len(cn), bool)), ("cat", cn == "cat"), ("dog", cn == "dog")):
        vv = v & m[:, None]
        n = int(vv.sum())
        if n == 0:
            res[g] = (float("nan"),) * 3 + (0,)
            continue
        res[g] = (float(rel[vv].mean()), float((rel[vv] <= 0.05).mean() * 100),
                  float((rel[vv] <= 0.1).mean() * 100), n)
    return res


def time_run(path, runs=20):
    s = session(path, threads=1)
    x = prep(np.full((1, IMG, IMG, 3), 128, np.uint8))
    n = s.get_inputs()[0].name
    for _ in range(2):
        s.run(None, {n: x})
    t = []
    for _ in range(runs):
        t0 = time.perf_counter()
        s.run(None, {n: x})
        t.append(time.perf_counter() - t0)
    return float(np.median(t) * 1000)


def cell(r):
    return " | ".join(f"{r[g][0]:.4f} / {r[g][1]:.1f}% / {r[g][2]:.1f}%" for g in ("all", "cat", "dog"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--out", default=str(HERE / "work" / "variants"))
    ap.add_argument("--work", default=str(HERE / "work"))
    ap.add_argument("--max-animals", type=int, default=500)
    ap.add_argument("--no-timing", action="store_true")
    a = ap.parse_args()
    out, work = Path(a.out), Path(a.work)
    V = build_variants(a.src, out)

    rng = np.random.default_rng(0)
    x = rng.standard_normal((1, 3, IMG, IMG)).astype(np.float32)
    s32 = session(V["fp32"])
    ref = s32.run(None, {s32.get_inputs()[0].name: x})[0]
    if "w16" in V:
        sw = session(V["w16"])
        d = float(np.abs(sw.run(None, {sw.get_inputs()[0].name: x})[0] - ref).max())
        log(f"w16 vs fp32 max abs heatmap diff on noise: {d:.5f} (heatmap max {float(np.abs(ref).max()):.3f})")

    items, imgdir = load_items(work, a.max_animals)
    cats = [it["cat"] for it in items]
    gt = [it["bbox"] for it in items]
    unit = np.array([max(b[2], b[3]) for b in gt], np.float32)
    t0 = time.time()
    crops, Ms = make_crops(imgdir, items, gt)
    log(f"crops done in {time.time() - t0:.0f}s")

    # 1. agreement with fp32 per variant
    P, C, HM, ms = {}, {}, {}, {}
    for name, p in V.items():
        t0 = time.time()
        HM[name] = run_heatmaps(session(p), crops)
        P[name], C[name] = predict(HM[name], Ms)
        ms[name] = float("nan") if a.no_timing else time_run(p)
        log(f"{name}: {ms[name]:.1f} ms/run (eval {time.time() - t0:.0f}s)")
    ref_po, ref_c = P["fp32"], C["fp32"]
    n_conf = int((ref_c >= 0.3).sum())
    res = {n: agree(P[n], ref_po, ref_c, unit, cats) for n in V}
    for n in V:
        log(n, res[n])

    def rank(n):  # higher % within 0.05, then % within 0.1, then faster
        r = res[n]["all"]
        return (round(r[1], 2), round(r[2], 2), -(ms[n] if ms[n] == ms[n] else 0))

    others = [n for n in V if n != "fp32"]
    int8s = [n for n in others if n.startswith("int8")]
    best_int8 = max(int8s, key=rank)
    best_all = max(others, key=rank)
    log("best int8:", best_int8, "best non-fp32:", best_all)

    # 2. flip test (fp32 and best non-fp32), agreement with plain fp32
    flip = {}
    for n in ("fp32", best_all):
        hm = run_heatmaps(session(V[n]), crops, flip=True)
        po, cf = predict(hm, Ms)
        flip[n] = (agree(po, ref_po, ref_c, unit, cats), float((cf - C[n]).mean()), float(C[n].mean()),
                   float(cf.mean()))
        log("flip", n, flip[n])

    # 3. box sensitivity on fp32
    jr = np.random.RandomState(1)
    jb = []
    for b in gt:
        x0, y0, w, h = b
        cx, cy = x0 + w / 2, y0 + h / 2
        w2, h2 = w * jr.uniform(0.8, 1.3), h * jr.uniform(0.8, 1.3)
        cx += jr.uniform(-0.1, 0.1) * w
        cy += jr.uniform(-0.1, 0.1) * h
        jb.append([cx - w2 / 2, cy - h2 / 2, w2, h2])
    jc, jM = make_crops(imgdir, items, jb)
    jpo, jcf = predict(run_heatmaps(s32, jc), jM)
    jit = agree(jpo, ref_po, ref_c, unit, cats)
    log("jitter", jit)

    kb, ok = [], np.zeros(len(items), bool)
    for i in range(len(items)):
        m = ref_c[i] >= 0.3
        if m.sum() >= 2:
            pts = ref_po[i][m]
            x0, y0 = pts.min(0)
            x1, y1 = pts.max(0)
            pad = 0.15 * max(x1 - x0, y1 - y0)
            kb.append([x0 - pad, y0 - pad, max(x1 - x0 + 2 * pad, 2), max(y1 - y0 + 2 * pad, 2)])
            ok[i] = True
        else:
            kb.append(gt[i])
    kc, kM = make_crops(imgdir, items, kb)
    kpo, kcf = predict(run_heatmaps(s32, kc), kM)
    kbox = agree(kpo, ref_po, ref_c, unit, cats, keep=ok)
    log("keypoint box", kbox, "usable", int(ok.sum()))
    # second pass: iterate once more from the keypoint box result (follow the animal over time)
    kb2 = []
    for i in range(len(items)):
        m = (kcf[i] >= 0.3)
        if ok[i] and m.sum() >= 2:
            pts = kpo[i][m]
            x0, y0 = pts.min(0)
            x1, y1 = pts.max(0)
            pad = 0.15 * max(x1 - x0, y1 - y0)
            kb2.append([x0 - pad, y0 - pad, max(x1 - x0 + 2 * pad, 2), max(y1 - y0 + 2 * pad, 2)])
        else:
            kb2.append(kb[i])
    kc2, kM2 = make_crops(imgdir, items, kb2)
    kpo2, _ = predict(run_heatmaps(s32, kc2), kM2)
    kbox2 = agree(kpo2, ref_po, ref_c, unit, cats, keep=ok)
    log("keypoint box x2", kbox2)

    # report
    G = "all | cat | dog"
    L = ["# Animal pose variants: agreement with fp32 and speed", "",
         f"Data: COCO val2017, {len(items)} animal boxes (cat, dog, horse, sheep, cow, elephant, bear, zebra, giraffe; "
         f"longer side >= 64 px, not crowd; seeded sample of at most {a.max_animals}). COCO has no animal keypoints, so "
         f"nothing here is accuracy against labels: it measures how far each variant's keypoints move from the fp32 "
         f"model's. Crop is exactly train.py (GT box, 25% padding, scale 1). Distances are in units of the GT box's "
         f"longer side; only keypoints where the fp32 heatmap peak is >= 0.3 count ({n_conf} keypoints; "
         f"cat {res['fp32']['cat'][3]}, dog {res['fp32']['dog'][3]}). Each cell: mean error / % within 0.05 / "
         f"% within 0.1. Animals: cat {cats.count('cat')}, dog {cats.count('dog')}, all {len(items)}. ms/run = "
         f"median of 20 runs, intra_op_num_threads=1, GitHub runner CPU.", "",
         "## 1. Agreement with fp32", "",
         f"| variant | bytes | sha256 | {G} | ms/run |", "|---|---|---|---|---|---|---|"]
    for n, p in V.items():
        L.append(f"| {n} | {p.stat().st_size} | {sha(p)[:12]} | {cell(res[n])} | {ms[n]:.1f} |")
    L += ["", f"Best int8 variant (within 0.05, then within 0.1, then speed): **{best_int8}**. Best non-fp32 variant: "
          f"**{best_all}**. The shipped file `public/models/animal-pose-vits14-int8pc.onnx` is the **{best_int8}** "
          f"variant, whatever its name.", "",
          "## 2. Flip test (crop + mirrored crop, left/right channels swapped, heatmaps averaged)", "",
          f"Agreement with plain fp32. Peak change = mean change of the heatmap peak (confidence) over all 17 "
          f"keypoints, flip minus plain, for the same model (rough proxy; averaging two heatmaps usually lowers peaks "
          f"a little when the two disagree).", "",
          f"| model | {G} | peak plain -> flip (change) |", "|---|---|---|---|---|"]
    for n in ("fp32", best_all):
        r, dc, c0, c1 = flip[n]
        L.append(f"| {n} + flip | {cell(r)} | {c0:.3f} -> {c1:.3f} ({dc:+.3f}) |")
    L += ["", "## 3. Box sensitivity (fp32)", "",
          "Reference is fp32 on the GT box. Cells as above.", "",
          f"| test | {G} |", "|---|---|---|---|",
          f"| jittered GT box (each side scale 0.8-1.3, centre shift up to 10%) | {cell(jit)} |",
          f"| box from fp32's own confident keypoints (>= 0.3), padded 15% of longer side each side, one step "
          f"({int(ok.sum())} animals with >= 2 such keypoints) | {cell(kbox)} |",
          f"| same, repeated a second time from the new keypoints | {cell(kbox2)} |", "",
          "Full sha256:", ""] + [f"- {n}: `{sha(p)}`" for n, p in V.items()]
    pub = HERE / "published"
    pub.mkdir(exist_ok=True)
    (pub / "variants_eval.md").write_text("\n".join(L) + "\n")
    (out / "best_int8.txt").write_text(f"animal-pose-vits14-{best_int8}.onnx")
    log("\n".join(L))


if __name__ == "__main__":
    main()
