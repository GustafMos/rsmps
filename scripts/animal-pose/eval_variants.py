"""Measure accuracy (PCK on AP-10K val split 1) and speed of several ONNX variants of the animal pose model.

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
import zipfile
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
def open_zip(work):
    zp = work / "ap-10k.zip"
    if zp.exists() and zipfile.is_zipfile(zp):
        log(f"DATASET: using the restored cache file {zp} ({zp.stat().st_size / 1e6:.0f} MB)")
        return zp
    log("DATASET: cache MISS (or not a zip), falling back to gdown like train.py")
    import gdown
    work.mkdir(parents=True, exist_ok=True)
    res = gdown.download(id=T.GDRIVE_ID, output=str(zp), quiet=False)
    if not res or not zipfile.is_zipfile(zp):
        sys.exit("could not get AP-10K")
    return zp


def load_val(zp, min_kp=3):
    z = zipfile.ZipFile(zp)
    names = {Path(n).name: n for n in z.namelist() if not n.endswith("/")}
    js = json.loads(z.read(names["ap10k-val-split1.json"]))
    cats = {c["id"]: c["name"] for c in js["categories"]}
    log("val categories:", sorted(cats.values()))
    imgs = {im["id"]: im for im in js["images"]}
    items = []
    for a in js["annotations"]:
        k3 = np.array(a["keypoints"], np.float32).reshape(K, 3)
        if (k3[:, 2] > 0).sum() >= min_kp and a["bbox"][2] > 1 and a["bbox"][3] > 1:
            items.append((a, k3))
    log(f"val: {len(imgs)} images, {len(items)} animals with >= {min_kp} labelled keypoints")
    return z, names, imgs, cats, items


def prep(x_u8):
    x = (x_u8.astype(np.float32) / 255.0 - T.MEAN) / T.STD
    return np.ascontiguousarray(x.transpose(0, 3, 1, 2))


def make_crops(z, names, imgs, items, jitter_rng=None):
    from PIL import Image
    crops = np.zeros((len(items), IMG, IMG, 3), np.uint8)
    Ms = np.zeros((len(items), 2, 3))
    cache_id, img = None, None
    order = sorted(range(len(items)), key=lambda i: items[i][0]["image_id"])
    for i in order:
        a, _ = items[i]
        if a["image_id"] != cache_id:
            img = Image.open(io.BytesIO(z.read(names[imgs[a["image_id"]]["file_name"]]))).convert("RGB")
            cache_id = a["image_id"]
        x, y, w, h = a["bbox"]
        if jitter_rng is not None:
            cx, cy = x + w / 2, y + h / 2
            w2, h2 = w * jitter_rng.uniform(0.8, 1.3), h * jitter_rng.uniform(0.8, 1.3)
            cx += jitter_rng.uniform(-0.1, 0.1) * w
            cy += jitter_rng.uniform(-0.1, 0.1) * h
            box = [cx - w2 / 2, cy - h2 / 2, w2, h2]
        else:
            box = a["bbox"]
        M = T.crop_matrix(box, 1.0, 0.0, (0.0, 0.0), False)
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
            hf = hf[:, T.FLIP_IDX][..., ::-1]
            h = (h + hf) / 2
        out.append(h[0])
    return np.stack(out)


def pck(hm, Ms, items, cats):
    pred, _ = T.decode(hm)
    po = T.to_original(pred, Ms)
    gt = np.stack([k for _, k in items])
    bb = np.array([a["bbox"] for a, _ in items], np.float32)
    cname = np.array([cats[a["category_id"]] for a, _ in items])
    v = gt[:, :, 2] > 0
    rel = np.linalg.norm(po - gt[:, :, :2], axis=-1) / np.maximum(bb[:, 2], bb[:, 3])[:, None]
    res = {}
    for g, m in (("all", np.ones(len(items), bool)), ("cat", cname == "cat"), ("dog", cname == "dog")):
        vv = v & m[:, None]
        n = max(int(vv.sum()), 1)
        res[g] = (float(((rel <= 0.05) & vv).sum() / n * 100), float(((rel <= 0.1) & vv).sum() / n * 100),
                  int(m.sum()))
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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--out", default=str(HERE / "work" / "variants"))
    ap.add_argument("--work", default=str(HERE / "work"))
    ap.add_argument("--max-animals", type=int, default=0, help="0 = all; else a seeded random subset")
    a = ap.parse_args()
    out, work = Path(a.out), Path(a.work)
    V = build_variants(a.src, out)

    # w16 sanity vs fp32 on random input
    rng = np.random.default_rng(0)
    x = rng.standard_normal((1, 3, IMG, IMG)).astype(np.float32)
    s32 = session(V["fp32"])
    ref = s32.run(None, {s32.get_inputs()[0].name: x})[0]
    if "w16" in V:
        sw = session(V["w16"])
        d = float(np.abs(sw.run(None, {sw.get_inputs()[0].name: x})[0] - ref).max())
        log(f"w16 vs fp32 max abs heatmap diff on noise: {d:.5f} (heatmap max {float(np.abs(ref).max()):.3f})")

    zp = open_zip(work)
    z, names, imgs, cats, items = load_val(zp)
    subset_note = f"all {len(items)} val animals"
    if a.max_animals and len(items) > a.max_animals:
        idx = np.random.RandomState(0).permutation(len(items))[:a.max_animals]
        items = [items[i] for i in sorted(idx)]
        subset_note = f"seeded random subset of {len(items)} val animals"
    t0 = time.time()
    crops, Ms = make_crops(z, names, imgs, items)
    log(f"crops done in {time.time() - t0:.0f}s")

    results, ms = {}, {}
    for name, p in V.items():
        t0 = time.time()
        hm = run_heatmaps(session(p), crops)
        results[name] = pck(hm, Ms, items, cats)
        ms[name] = time_run(p)
        log(f"{name}: {results[name]}  {ms[name]:.1f} ms/run  (eval {time.time() - t0:.0f}s)")

    int8s = [n for n in V if n.startswith("int8")]
    best_int8 = max(int8s, key=lambda n: results[n]["all"][1])
    best_all = max([n for n in V if n != "fp32"], key=lambda n: results[n]["all"][1])
    log("best int8:", best_int8, "best overall non-fp32:", best_all)

    # (f) flip test on the best non-fp32 variant
    sb = session(V[best_all])
    hm = run_heatmaps(sb, crops, flip=True)
    flip_res = pck(hm, Ms, items, cats)
    log("flip test:", flip_res)
    # (g) sloppy boxes
    jc, jM = make_crops(z, names, imgs, items, np.random.RandomState(1))
    jit_res = pck(run_heatmaps(sb, jc), jM, items, cats)
    log("jittered box:", jit_res)

    # report
    def cell(r):
        return " | ".join(f"{r[g][0]:.1f} / {r[g][1]:.1f}" for g in ("all", "cat", "dog"))

    L = ["# Animal pose variants: accuracy and speed", "",
         f"Evaluated on AP-10K val split 1, {subset_note} (>= 3 labelled keypoints), cropped with the ground-truth box "
         f"exactly like train.py (padding 25%, no augmentation). PCK normalised by the longer GT box side; cells are "
         f"PCK@0.05 / PCK@0.1 in %. Animals: all {results['fp32']['all'][2]}, cat {results['fp32']['cat'][2]}, "
         f"dog {results['fp32']['dog'][2]}. ms/run = median of 20 runs, 1 thread, GitHub runner CPU.", "",
         "| variant | bytes | sha256 | all | cat | dog | ms/run |", "|---|---|---|---|---|---|---|"]
    for n, p in V.items():
        L.append(f"| {n} | {p.stat().st_size} | {sha(p)[:16]}... | {cell(results[n])} | {ms[n]:.1f} |")
    L += ["", f"Best int8 variant (PCK@0.1, all): **{best_int8}**. Best non-fp32 variant used for the next two tests: "
          f"**{best_all}**.", "",
          f"| test on {best_all} | all | cat | dog |", "|---|---|---|---|"]
    r0 = results[best_all]
    L.append(f"| plain (GT box) | " + " | ".join(f"{r0[g][0]:.1f} / {r0[g][1]:.1f}" for g in ("all", "cat", "dog")) + " |")
    L.append(f"| flip test (2x cost) | " + " | ".join(f"{flip_res[g][0]:.1f} / {flip_res[g][1]:.1f}" for g in ("all", "cat", "dog")) + " |")
    L.append(f"| sloppy box (scale 0.8-1.3 per side, centre shift up to 10%) | " + " | ".join(f"{jit_res[g][0]:.1f} / {jit_res[g][1]:.1f}" for g in ("all", "cat", "dog")) + " |")
    L += ["", "Full sha256:", ""] + [f"- {n}: `{sha(p)}`" for n, p in V.items()]
    pub = HERE / "published"
    pub.mkdir(exist_ok=True)
    (pub / "variants_eval.md").write_text("\n".join(L) + "\n")
    (out / "best_int8.txt").write_text(f"animal-pose-vits14-{best_int8}.onnx")
    log("\n".join(L))


if __name__ == "__main__":
    main()
