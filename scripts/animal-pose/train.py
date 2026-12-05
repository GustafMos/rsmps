#!/usr/bin/env python3
"""Train our own animal (cat/dog/four-legged) keypoint model, CPU friendly.

Data      : AP-10K only (CC-BY-4.0), 17 keypoints.
Backbone  : DINOv2 ViT-S/14 (Apache-2.0 code + weights), FROZEN, features cached once.
Head      : small conv/deconv head -> 17 heatmaps (56x56), trained on the cached features.
Output    : one ONNX (backbone + head) + fp16 variant + eval table + model_card.md.

Stages (each resumes from cached outputs):  prepare, features, train, eval, export
    python scripts/animal-pose/train.py --stage all
    python scripts/animal-pose/train.py --stage all --synthetic --random-backbone --epochs 3   # smoke test

See README.md next to this file.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import random
import sys
import time
import zipfile
from pathlib import Path

import warnings

import numpy as np

warnings.filterwarnings("ignore", message="the float32 number")

HERE = Path(__file__).resolve().parent

# ---------------------------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------------------------
# Official AP-10K keypoint order (README of github.com/AlexTheBad/AP-10K, table 1..17).
KP_NAMES = [
    "left_eye", "right_eye", "nose", "neck", "root_of_tail",
    "left_shoulder", "left_elbow", "left_front_paw",
    "right_shoulder", "right_elbow", "right_front_paw",
    "left_hip", "left_knee", "left_back_paw",
    "right_hip", "right_knee", "right_back_paw",
]
K = len(KP_NAMES)
# 0-based index pairs swapped when an image is mirrored.
FLIP_PAIRS = [(0, 1), (5, 8), (6, 9), (7, 10), (11, 14), (12, 15), (13, 16)]
FLIP_IDX = list(range(K))
for _a, _b in FLIP_PAIRS:
    FLIP_IDX[_a], FLIP_IDX[_b] = _b, _a
# Per-keypoint OKS constants of AP-10K (same as mmpose / the official evaluation).
SIGMAS = np.array([0.025, 0.025, 0.026, 0.035, 0.035, 0.079, 0.072, 0.062, 0.079, 0.072, 0.062,
                   0.107, 0.087, 0.089, 0.107, 0.087, 0.089], dtype=np.float64)

GDRIVE_ID = "1-FNNGcdtAQRehYYkGY1y4wzFNg4iWNad"  # ap-10k.zip (labelled set), from the official README
GDRIVE_URL = f"https://drive.google.com/uc?id={GDRIVE_ID}"
DINO_URL = "https://dl.fbaipublicfiles.com/dinov2/dinov2_vits14/dinov2_vits14_pretrain.pth"

IMG = 224            # model input size
PATCH = 14
GRID = IMG // PATCH  # 16 patch grid
DIM = 384            # ViT-S width
HM = 56              # heatmap size (IMG / 4)
PAD = 0.25           # bbox padding
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)  # ImageNet statistics (just numbers)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)
FILL = (124, 116, 104)

STAGES = ["prepare", "features", "train", "eval", "export"]


def log(*a):
    print(time.strftime("[%H:%M:%S]"), *a, flush=True)


# ---------------------------------------------------------------------------------------------
# Paths / state
# ---------------------------------------------------------------------------------------------
class Ctx:
    def __init__(self, args):
        self.args = args
        suffix = "-synthetic" if args.synthetic else ""
        self.work = Path(args.work_dir) if args.work_dir else HERE / f"work{suffix}"
        self.out = Path(args.out_dir) if args.out_dir else HERE / f"out{suffix}"
        self.work.mkdir(parents=True, exist_ok=True)
        self.out.mkdir(parents=True, exist_ok=True)
        self.t0 = time.time()
        self.state_path = self.work / "state.json"
        self.state = json.loads(self.state_path.read_text()) if self.state_path.exists() else {"spent": {}}

    def save_state(self):
        self.state_path.write_text(json.dumps(self.state, indent=2))

    def add_spent(self, stage, seconds):
        self.state["spent"][stage] = self.state["spent"].get(stage, 0.0) + seconds
        self.save_state()

    def spent(self, *stages):
        return sum(self.state["spent"].get(s, 0.0) for s in stages)

    def p(self, name):
        return self.work / name


# ---------------------------------------------------------------------------------------------
# Stage 1: prepare  (dataset -> augmented 224x224 crops + keypoints)
# ---------------------------------------------------------------------------------------------
def make_synthetic(root: Path, n_train=40, n_val=10, seed=0):
    """Tiny fake dataset in AP-10K layout: <root>/annotations/*.json and <root>/data/*.jpg"""
    from PIL import Image, ImageDraw

    rng = random.Random(seed)
    (root / "annotations").mkdir(parents=True, exist_ok=True)
    (root / "data").mkdir(parents=True, exist_ok=True)
    # fixed body template (relative to bbox), roughly an animal seen from the side
    tmpl = np.array([
        [0.85, 0.15], [0.92, 0.18], [0.97, 0.25], [0.78, 0.30], [0.05, 0.30],
        [0.70, 0.45], [0.72, 0.65], [0.72, 0.90], [0.62, 0.45], [0.64, 0.65], [0.64, 0.90],
        [0.20, 0.45], [0.22, 0.65], [0.22, 0.90], [0.12, 0.45], [0.14, 0.65], [0.14, 0.90]])
    colors = [tuple(int(c) for c in np.random.RandomState(i).randint(40, 255, 3)) for i in range(K)]
    cats = [{"id": 1, "name": "cat", "supercategory": "Felidae"}, {"id": 2, "name": "dog", "supercategory": "Canidae"}]
    for split, n in (("train", n_train), ("val", n_val)):
        images, anns = [], []
        for i in range(n):
            W, H = rng.choice([320, 400, 480]), rng.choice([240, 300, 360])
            arr = (np.random.RandomState(rng.randint(0, 10**6)).rand(H, W, 3) * 90 + 80).astype(np.uint8)
            img = Image.fromarray(arr)
            d = ImageDraw.Draw(img)
            iid = len(images) + 1 + (0 if split == "train" else 100000)
            fname = f"{iid:012d}.jpg"
            n_an = rng.choice([1, 1, 2])
            for _ in range(n_an):
                bw, bh = rng.randint(100, min(W - 10, 260)), rng.randint(70, min(H - 10, 200))
                bx, by = rng.randint(0, W - bw), rng.randint(0, H - bh)
                d.rectangle([bx, by, bx + bw, by + bh], fill=(150, 130, 110))
                kps = []
                for k in range(K):
                    x, y = bx + tmpl[k, 0] * bw, by + tmpl[k, 1] * bh
                    d.ellipse([x - 4, y - 4, x + 4, y + 4], fill=colors[k])
                    v = 0 if rng.random() < 0.1 else 2
                    kps += [round(x, 1), round(y, 1), v] if v else [0, 0, 0]
                anns.append({"id": len(anns) + 1 + (0 if split == "train" else 100000), "image_id": iid,
                             "category_id": rng.choice([1, 2]), "bbox": [bx, by, bw, bh], "area": bw * bh,
                             "iscrowd": 0, "keypoints": kps, "num_keypoints": sum(1 for k in range(K) if kps[3 * k + 2])})
            img.save(root / "data" / fname, quality=92)
            images.append({"id": iid, "file_name": fname, "width": W, "height": H})
        (root / "annotations" / f"ap10k-{split}-split1.json").write_text(
            json.dumps({"images": images, "annotations": anns, "categories": cats}))
    log(f"synthetic dataset written to {root}")


def download_dataset(ctx: Ctx) -> Path:
    """Return the directory that contains annotations/ and the images. Never committed."""
    a = ctx.args
    root = ctx.work / "ap-10k"
    if (root / ".extracted").exists():
        return root
    zpath = Path(a.dataset_zip) if a.dataset_zip else ctx.work / "ap-10k.zip"
    if not zpath.exists():
        root.mkdir(parents=True, exist_ok=True)
        ok = False
        err = None
        if a.dataset_url:
            try:
                import urllib.request
                log(f"downloading dataset from {a.dataset_url}")
                urllib.request.urlretrieve(a.dataset_url, zpath)
                ok = True
            except Exception as e:  # noqa
                err = e
                log("dataset_url download failed:", e)
        if not ok:
            try:
                import gdown
                log(f"downloading AP-10K from Google Drive id {a.gdrive_id} with gdown")
                res = gdown.download(id=a.gdrive_id, output=str(zpath), quiet=False)
                ok = bool(res) and zpath.exists()
            except Exception as e:  # noqa
                err = e
                log("gdown failed:", e)
        if not ok:
            sys.exit(f"Could not download AP-10K ({err}). Download ap-10k.zip by hand from the link in "
                     "https://github.com/AlexTheBad/AP-10K and pass --dataset-zip /path/ap-10k.zip "
                     "(or host it somewhere and pass --dataset-url). See README.md.")
    if not zipfile.is_zipfile(zpath):
        zpath.unlink(missing_ok=True)
        sys.exit(f"{zpath} is not a zip file (Google Drive quota page?). Retry later or use --dataset-zip.")
    log(f"extracting {zpath} ({zpath.stat().st_size / 1e6:.0f} MB)")
    root.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zpath) as z:
        z.extractall(root)
    (root / ".extracted").write_text("ok")
    if not a.keep_zip and not a.dataset_zip:
        zpath.unlink(missing_ok=True)  # free disk space on the runner
    return root


def find_dataset_files(root: Path):
    ann = {}
    images = {}
    for dp, _, fns in os.walk(root):
        for fn in fns:
            if fn.endswith(".json") and fn.startswith("ap10k-") and "split1" in fn:
                ann[fn] = Path(dp) / fn
            elif fn.lower().endswith((".jpg", ".jpeg", ".png")):
                images[fn] = Path(dp) / fn
    for need in ("ap10k-train-split1.json", "ap10k-val-split1.json"):
        if need not in ann:
            sys.exit(f"{need} not found under {root}")
    return ann, images


def crop_matrix(bbox, scale, rot_deg, shift, flip):
    """Forward affine (2x3) mapping original-image coords to the 224x224 crop."""
    x, y, w, h = bbox
    cx, cy = x + w / 2 + shift[0] * max(w, h), y + h / 2 + shift[1] * max(w, h)
    s = max(w, h) * (1 + PAD)  # pad 25%: crop side = 1.25 x longest bbox side (aspect kept)
    k = IMG / s * scale
    th = math.radians(rot_deg)
    A = k * np.array([[math.cos(th), -math.sin(th)], [math.sin(th), math.cos(th)]])
    if flip:
        A = np.array([[-1.0, 0.0], [0.0, 1.0]]) @ A
    t = np.array([IMG / 2, IMG / 2]) - A @ np.array([cx, cy])
    return np.concatenate([A, t[:, None]], axis=1)


def warp(img, M):
    from PIL import Image

    W0, H0 = img.size
    k = math.sqrt(abs(np.linalg.det(M[:, :2])))
    Mu = M.copy()
    src = img
    if k < 0.6:
        r = k / 0.6
        nw, nh = max(1, round(W0 * r)), max(1, round(H0 * r))
        src = img.resize((nw, nh), Image.BILINEAR, reducing_gap=2.0)
        D = np.diag([nw / W0, nh / H0])  # orig -> shrunken coords
        Mu = np.concatenate([M[:, :2] @ np.linalg.inv(D), M[:, 2:]], axis=1)
    A = Mu[:, :2]
    Ainv = np.linalg.inv(A)
    tinv = -Ainv @ Mu[:, 2]
    coeffs = (Ainv[0, 0], Ainv[0, 1], tinv[0], Ainv[1, 0], Ainv[1, 1], tinv[1])
    return src.transform((IMG, IMG), Image.AFFINE, coeffs, resample=Image.BILINEAR, fillcolor=FILL)


def stage_prepare(ctx: Ctx):
    from PIL import Image

    a = ctx.args
    if ctx.p("prepare.done").exists():
        log("prepare: already done")
        return
    t0 = time.time()
    if a.synthetic:
        root = ctx.work / "synthetic"
        if not (root / "annotations").exists():
            make_synthetic(root)
    else:
        root = download_dataset(ctx)
    ann_files, images = find_dataset_files(root)
    rng = np.random.RandomState(a.seed)
    for split, copies, max_img in (("train", 1 + a.aug_copies, a.max_train_images), ("val", 1, a.max_val_images)):
        js = json.loads(ann_files[f"ap10k-{split}-split1.json"].read_text())
        cats = {c["id"]: c["name"] for c in js["categories"]}
        log(f"{split}: categories = {sorted(cats.values())}")
        imgs = {im["id"]: im for im in js["images"]}
        anns = [x for x in js["annotations"]
                if x.get("num_keypoints", 0) > 0 and max(x["bbox"][2], x["bbox"][3]) >= 24]
        by_img = {}
        for x in anns:
            by_img.setdefault(x["image_id"], []).append(x)
        ids = sorted(by_img)
        if max_img:
            ids = ids[:max_img]
        anns = [x for i in ids for x in by_img[i]]
        N = len(anns) * copies
        log(f"{split}: {len(ids)} images, {len(anns)} animals, {N} crops")
        crops = np.lib.format.open_memmap(ctx.p(f"crops_{split}.npy"), mode="w+", dtype=np.uint8, shape=(N, IMG, IMG, 3))
        kps = np.zeros((N, K, 2), np.float32)
        vis = np.zeros((N, K), bool)
        Ms = np.zeros((N, 2, 3), np.float64)
        gt = np.zeros((N, K, 3), np.float32)   # original-image keypoints (for eval)
        bb = np.zeros((N, 4), np.float32)
        area = np.zeros(N, np.float32)
        cat = np.zeros(N, np.int32)
        flipped = np.zeros(N, bool)
        n = 0
        for ii, iid in enumerate(ids):
            im = imgs[iid]
            fp = images.get(im["file_name"])
            if fp is None:
                sys.exit(f"image {im['file_name']} missing from dataset")
            img = Image.open(fp).convert("RGB")
            for x in by_img[iid]:
                k3 = np.array(x["keypoints"], np.float32).reshape(K, 3)
                for c in range(copies):
                    if c == 0:
                        sc, rot, sh, fl = 1.0, 0.0, (0.0, 0.0), False
                    else:  # light augmentation: flip (with L/R swap), scale, rotate, shift
                        sc = float(rng.uniform(0.85, 1.15))
                        rot = float(rng.uniform(-20, 20))
                        sh = (float(rng.uniform(-0.06, 0.06)), float(rng.uniform(-0.06, 0.06)))
                        fl = bool(rng.rand() < 0.5)
                    M = crop_matrix(x["bbox"], sc, rot, sh, fl)
                    crops[n] = np.asarray(warp(img, M))
                    p = k3[:, :2] @ M[:, :2].T + M[:, 2]
                    v = k3[:, 2] > 0
                    if fl:
                        p, v = p[FLIP_IDX], v[FLIP_IDX]
                    v = v & (p[:, 0] >= 0) & (p[:, 0] < IMG) & (p[:, 1] >= 0) & (p[:, 1] < IMG)
                    kps[n], vis[n], Ms[n] = p, v, M
                    gt[n], bb[n], area[n] = k3, x["bbox"], x.get("area", x["bbox"][2] * x["bbox"][3])
                    cat[n], flipped[n] = x["category_id"], fl
                    n += 1
            if ii % 500 == 0:
                log(f"  {split}: {ii}/{len(ids)} images")
        crops.flush()
        np.savez(ctx.p(f"meta_{split}.npz"), kps=kps, vis=vis, M=Ms, gt=gt, bbox=bb, area=area, cat=cat, flipped=flipped,
                 cat_names=json.dumps({str(k): v for k, v in cats.items()}))
        del crops
    ctx.p("prepare.done").write_text("ok")
    ctx.add_spent("prepare", time.time() - t0)


# ---------------------------------------------------------------------------------------------
# DINOv2 ViT-S/14 re-implementation (state-dict compatible with the official facebookresearch/dinov2
# checkpoint, so no repo clone is needed and the graph exports cleanly to ONNX)
# ---------------------------------------------------------------------------------------------
def build_models():
    import torch
    import torch.nn as nn
    import torch.nn.functional as F

    class LayerScale(nn.Module):
        def __init__(s, d):
            super().__init__()
            s.gamma = nn.Parameter(torch.ones(d))

        def forward(s, x):
            return x * s.gamma

    class Attention(nn.Module):
        def __init__(s, d, h):
            super().__init__()
            s.h = h
            s.scale = float((d // h) ** -0.5)
            s.qkv = nn.Linear(d, d * 3, bias=True)
            s.proj = nn.Linear(d, d)

        def forward(s, x):
            B, N, C = x.shape
            qkv = s.qkv(x).reshape(B, N, 3, s.h, C // s.h).permute(2, 0, 3, 1, 4)
            q, k, v = qkv[0], qkv[1], qkv[2]
            att = ((q * s.scale) @ k.transpose(-2, -1)).softmax(dim=-1)
            return s.proj((att @ v).transpose(1, 2).reshape(B, N, C))

    class Mlp(nn.Module):
        def __init__(s, d):
            super().__init__()
            s.fc1 = nn.Linear(d, d * 4)
            s.fc2 = nn.Linear(d * 4, d)

        def forward(s, x):
            return s.fc2(F.gelu(s.fc1(x)))

    class Block(nn.Module):
        def __init__(s, d, h):
            super().__init__()
            s.norm1 = nn.LayerNorm(d, eps=1e-6)
            s.attn = Attention(d, h)
            s.ls1 = LayerScale(d)
            s.norm2 = nn.LayerNorm(d, eps=1e-6)
            s.mlp = Mlp(d)
            s.ls2 = LayerScale(d)

        def forward(s, x):
            x = x + s.ls1(s.attn(s.norm1(x)))
            return x + s.ls2(s.mlp(s.norm2(x)))

    class PatchEmbed(nn.Module):
        def __init__(s, d):
            super().__init__()
            s.proj = nn.Conv2d(3, d, PATCH, PATCH)

        def forward(s, x):
            return s.proj(x).flatten(2).transpose(1, 2)

    class DinoV2S(nn.Module):
        """ViT-S/14, 12 blocks, 6 heads, width 384. forward(x[B,3,224,224]) -> patch tokens [B,256,384]."""

        def __init__(s):
            super().__init__()
            s.patch_embed = PatchEmbed(DIM)
            s.cls_token = nn.Parameter(torch.zeros(1, 1, DIM))
            s.pos_embed = nn.Parameter(torch.zeros(1, 1 + 37 * 37, DIM))  # official: 518/14 = 37
            s.mask_token = nn.Parameter(torch.zeros(1, DIM))
            s.blocks = nn.ModuleList([Block(DIM, 6) for _ in range(12)])
            s.norm = nn.LayerNorm(DIM, eps=1e-6)
            nn.init.trunc_normal_(s.pos_embed, std=0.02)
            nn.init.trunc_normal_(s.cls_token, std=0.02)
            s.register_buffer("pos_fixed", torch.zeros(1, 1 + GRID * GRID, DIM), persistent=False)

        def finalize(s):
            """Resample the 37x37 position grid to our fixed 16x16 grid once (no dynamic ops in the ONNX graph)."""
            with torch.no_grad():
                cls_pos, patch_pos = s.pos_embed[:, :1], s.pos_embed[:, 1:]
                g = int(math.sqrt(patch_pos.shape[1]))
                pp = patch_pos.reshape(1, g, g, DIM).permute(0, 3, 1, 2)
                pp = F.interpolate(pp.float(), size=(GRID, GRID), mode="bicubic", align_corners=False)
                pp = pp.permute(0, 2, 3, 1).reshape(1, GRID * GRID, DIM)
                s.pos_fixed.copy_(torch.cat([cls_pos, pp], dim=1))
            return s

        def forward(s, x):
            x = s.patch_embed(x)
            x = torch.cat([s.cls_token.expand(x.shape[0], -1, -1), x], dim=1) + s.pos_fixed
            for b in s.blocks:
                x = b(x)
            return s.norm(x)[:, 1:]

    class Head(nn.Module):
        """patch tokens [B,256,384] -> heatmaps [B,17,56,56]."""

        def __init__(s, c1=192, c2=96):
            super().__init__()

            def cbr(m, c):
                return nn.Sequential(m, nn.BatchNorm2d(c), nn.ReLU(inplace=True))

            s.proj = cbr(nn.Conv2d(DIM, c1, 1, bias=False), c1)
            s.mix = cbr(nn.Conv2d(c1, c1, 3, padding=1, bias=False), c1)
            s.up = cbr(nn.ConvTranspose2d(c1, c2, 4, 2, 1, bias=False), c2)  # 16 -> 32
            s.refine = cbr(nn.Conv2d(c2, c2, 3, padding=1, bias=False), c2)
            s.out = nn.Conv2d(c2, K, 1)

        def forward(s, tokens):
            B = tokens.shape[0]
            x = tokens.transpose(1, 2).reshape(B, DIM, GRID, GRID)
            x = s.refine(s.up(s.mix(s.proj(x))))
            return F.interpolate(s.out(x), size=(HM, HM), mode="bilinear", align_corners=False)

    class Full(nn.Module):
        def __init__(s, backbone, head):
            super().__init__()
            s.backbone, s.head = backbone, head

        def forward(s, x):
            return s.head(s.backbone(x))

    return DinoV2S, Head, Full


def get_backbone(ctx: Ctx):
    import torch

    DinoV2S, _, _ = build_models()
    m = DinoV2S()
    if ctx.args.random_backbone:
        rp = ctx.p("backbone_random.pt")
        if rp.exists():
            m.load_state_dict(torch.load(rp), strict=True)
        else:
            torch.manual_seed(0)
            m = DinoV2S()
            torch.save(m.state_dict(), rp)
        log("backbone: RANDOM weights (smoke test only)")
    else:
        hub_dir = ctx.work / "torch_hub"
        torch.hub.set_dir(str(hub_dir))
        log(f"backbone: loading official DINOv2 ViT-S/14 weights from {DINO_URL}")
        sd = torch.hub.load_state_dict_from_url(DINO_URL, map_location="cpu", progress=False)
        res = m.load_state_dict(sd, strict=False)
        bad = [k for k in res.missing_keys if k != "pos_fixed"] + list(res.unexpected_keys)
        if bad:
            sys.exit(f"DINOv2 checkpoint keys do not match our ViT-S/14 definition: {bad[:10]}")
    m.finalize()
    m.eval()
    for p in m.parameters():
        p.requires_grad_(False)
    return m


def to_input(crops_u8):
    """uint8 [B,224,224,3] -> float32 [B,3,224,224], ImageNet mean/std normalised."""
    import torch

    x = (crops_u8.astype(np.float32) / 255.0 - MEAN) / STD
    return torch.from_numpy(np.ascontiguousarray(x.transpose(0, 3, 1, 2)))


# ---------------------------------------------------------------------------------------------
# Stage 2: features
# ---------------------------------------------------------------------------------------------
def stage_features(ctx: Ctx):
    import torch

    t0 = time.time()
    backbone = None
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    log(f"features on {dev}")
    for split in ("val", "train"):
        crops = np.load(ctx.p(f"crops_{split}.npy"), mmap_mode="r") if ctx.p(f"crops_{split}.npy").exists() else None
        done_flag = ctx.p(f"feats_{split}.done")
        if done_flag.exists():
            log(f"features[{split}]: already done")
            continue
        if crops is None:
            sys.exit(f"crops_{split}.npy missing; run stage prepare (crops are deleted after features unless --keep-crops)")
        if backbone is None:
            backbone = get_backbone(ctx).to(dev)
        N = len(crops)
        fpath = ctx.p(f"feats_{split}.f16")
        prog = ctx.p(f"feats_{split}.progress")
        start = int(prog.read_text()) if prog.exists() and fpath.exists() else 0
        mm = np.memmap(fpath, dtype=np.float16, mode="r+" if fpath.exists() else "w+", shape=(N, GRID * GRID, DIM))
        bs = 32
        ts = time.time()
        with torch.inference_mode():
            for i in range(start, N, bs):
                x = to_input(np.asarray(crops[i:i + bs]))
                mm[i:i + bs] = backbone(x.to(dev)).cpu().numpy().astype(np.float16)
                if (i // bs) % 10 == 0:
                    mm.flush()
                    prog.write_text(str(min(N, i + bs)))
                    done = i + bs - start
                    rate = done / (time.time() - ts)
                    log(f"features[{split}] {min(N, i + bs)}/{N}  {rate:.1f} img/s  eta {(N - i - bs) / max(rate, 1e-6) / 60:.1f} min")
        mm.flush()
        del mm
        done_flag.write_text("ok")
        ctx.add_spent("features", time.time() - t0)
        t0 = time.time()
        if split == "train" and not ctx.args.keep_crops:
            del crops
            ctx.p("crops_train.npy").unlink(missing_ok=True)  # free disk
    ctx.add_spent("features", time.time() - t0)


# ---------------------------------------------------------------------------------------------
# Heatmap helpers / metrics
# ---------------------------------------------------------------------------------------------
def make_targets(kps, vis, sigma=2.0):
    """kps [B,K,2] crop px, vis [B,K] -> heatmaps [B,K,56,56] (torch)."""
    import torch

    c = kps / (IMG / HM) - 0.5  # centre in heatmap pixel-index space
    g = torch.arange(HM, dtype=torch.float32)
    dx = (g[None, None, None, :] - c[..., 0, None, None]) ** 2
    dy = (g[None, None, :, None] - c[..., 1, None, None]) ** 2
    return torch.exp(-(dx + dy) / (2 * sigma ** 2)) * vis[..., None, None]


def decode(hm):
    """heatmaps [B,K,H,W] (numpy) -> coords in crop pixels [B,K,2], confidence [B,K]."""
    B, Kk, H, W = hm.shape
    flat = hm.reshape(B, Kk, -1)
    idx = flat.argmax(-1)
    conf = flat.max(-1)
    py, px = idx // W, idx % W
    bi, ki = np.arange(B)[:, None], np.arange(Kk)[None, :]

    def at(yy, xx):
        return hm[bi, ki, np.clip(yy, 0, H - 1), np.clip(xx, 0, W - 1)]

    dx = np.sign(at(py, px + 1) - at(py, px - 1)) * ((px > 0) & (px < W - 1))
    dy = np.sign(at(py + 1, px) - at(py - 1, px)) * ((py > 0) & (py < H - 1))
    cx = (px + 0.5 + 0.25 * dx) * (IMG / W)
    cy = (py + 0.5 + 0.25 * dy) * (IMG / H)
    return np.stack([cx, cy], -1).astype(np.float32), conf.astype(np.float32)


def to_original(pred_crop, M):
    """Invert the crop affine for every sample. pred [N,K,2], M [N,2,3]."""
    A, t = M[:, :, :2], M[:, :, 2]
    Ainv = np.linalg.inv(A)
    return np.einsum("nij,nkj->nki", Ainv, pred_crop - t[:, None, :])


def oks_ap(oks, scores):
    """COCO-style AP averaged over OKS 0.50:0.05:0.95 (one prediction per GT animal)."""
    n = len(oks)
    order = np.argsort(-scores, kind="stable")
    o = oks[order]
    aps = {}
    for thr in np.arange(0.5, 0.96, 0.05):
        tp = (o >= thr).astype(np.float64)
        ctp = np.cumsum(tp)
        prec = ctp / (np.arange(n) + 1)
        rec = ctp / n
        for i in range(n - 2, -1, -1):
            prec[i] = max(prec[i], prec[i + 1])
        inds = np.searchsorted(rec, np.linspace(0, 1, 101), side="left")
        q = np.array([prec[i] if i < n else 0.0 for i in inds])
        aps[round(float(thr), 2)] = float(q.mean())
    return float(np.mean(list(aps.values()))), aps[0.5], aps[0.75]


def evaluate_preds(pred_orig, conf, meta, names_by_group):
    """-> dict group -> metrics. pred_orig [N,K,2] in original image pixels."""
    gt, bb, area, cat = meta["gt"], meta["bbox"], meta["area"], meta["cat"]
    catmap = {int(k): v for k, v in json.loads(str(meta["cat_names"])).items()}
    cname = np.array([catmap.get(int(c), "?") for c in cat])
    groups = {"all": np.ones(len(gt), bool)}
    for g, names in names_by_group.items():
        m = np.isin(cname, names)
        if m.any():
            groups[g] = m
        else:
            log(f"WARNING: no validation animals of class {g} (looked for {names}); categories: {sorted(set(cname))}")
    res = {}
    for g, m in groups.items():
        v = gt[m, :, 2] > 0
        d = np.linalg.norm(pred_orig[m] - gt[m, :, :2], axis=-1)
        norm = np.maximum(bb[m, 2], bb[m, 3])[:, None]
        rel = d / norm
        r = {"n_animals": int(m.sum()), "n_keypoints": int(v.sum()), "per_keypoint": {}}
        for thr in (0.05, 0.1):
            r[f"pck@{thr}"] = float(((rel <= thr) & v).sum() / max(v.sum(), 1))
        for k in range(K):
            vk = v[:, k]
            r["per_keypoint"][KP_NAMES[k]] = {
                "n": int(vk.sum()),
                "pck@0.05": float(((rel[:, k] <= 0.05) & vk).sum() / max(vk.sum(), 1)),
                "pck@0.1": float(((rel[:, k] <= 0.1) & vk).sum() / max(vk.sum(), 1)),
                "mean_err_over_bbox": float(rel[:, k][vk].mean()) if vk.any() else float("nan"),
            }
        vars_ = (SIGMAS * 2) ** 2
        e = (d ** 2) / vars_[None, :] / (area[m][:, None] + np.spacing(1)) / 2
        oks = np.array([np.exp(-e[i][v[i]]).mean() if v[i].any() else 0.0 for i in range(len(e))])
        score = conf[m].mean(1)
        r["oks_mean"] = float(oks.mean())
        r["mAP"], r["AP50"], r["AP75"] = oks_ap(oks, score)
        res[g] = r
    return res


def table_md(res):
    lines = []
    for g, r in res.items():
        lines.append(f"### {g}  ({r['n_animals']} animals, {r['n_keypoints']} labelled keypoints)")
        lines.append(f"PCK@0.05 = {r['pck@0.05'] * 100:.1f}%   PCK@0.1 = {r['pck@0.1'] * 100:.1f}%   "
                     f"OKS mAP = {r['mAP'] * 100:.1f}   AP50 = {r['AP50'] * 100:.1f}   AP75 = {r['AP75'] * 100:.1f}   "
                     f"mean OKS = {r['oks_mean']:.3f}")
        lines.append("")
        lines.append("| keypoint | n | PCK@0.05 | PCK@0.1 | mean error / bbox |")
        lines.append("|---|---:|---:|---:|---:|")
        for k, v in r["per_keypoint"].items():
            lines.append(f"| {k} | {v['n']} | {v['pck@0.05'] * 100:.1f} | {v['pck@0.1'] * 100:.1f} | {v['mean_err_over_bbox']:.3f} |")
        lines.append("")
    return "\n".join(lines)


def group_names(args):
    return {"cat": [s.strip() for s in args.cat_names.split(",")], "dog": [s.strip() for s in args.dog_names.split(",")]}


def predict_val_from_features(ctx, head):
    import torch

    meta = dict(np.load(ctx.p("meta_val.npz")))
    N = len(meta["kps"])
    feats = np.memmap(ctx.p("feats_val.f16"), dtype=np.float16, mode="r", shape=(N, GRID * GRID, DIM))
    head.eval()
    out = []
    with torch.inference_mode():
        for i in range(0, N, 128):
            out.append(head(torch.from_numpy(np.array(feats[i:i + 128])).float()).numpy())
    hm = np.concatenate(out)
    pc, conf = decode(hm)
    return meta, to_original(pc, meta["M"]), conf


# ---------------------------------------------------------------------------------------------
# Stage 3: train head
# ---------------------------------------------------------------------------------------------
def stage_train(ctx: Ctx):
    import torch

    a = ctx.args
    torch.set_num_threads(a.threads or os.cpu_count())
    torch.manual_seed(a.seed)
    if ctx.p("train.done").exists():
        log("train: already done")
        return
    _, Head, _ = build_models()
    meta = dict(np.load(ctx.p("meta_train.npz")))
    N = len(meta["kps"])
    log(f"loading {N} cached feature maps into RAM ({N * GRID * GRID * DIM * 2 / 1e9:.1f} GB)")
    feats = torch.from_numpy(np.fromfile(ctx.p("feats_train.f16"), dtype=np.float16).reshape(N, GRID * GRID, DIM))
    kps = torch.from_numpy(meta["kps"])
    vis = torch.from_numpy(meta["vis"]).float()
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    head = Head().to(dev)
    opt = torch.optim.Adam(head.parameters(), lr=a.lr)
    ck = ctx.p("head.pt")
    epoch, trained, it = 0, 0.0, 0
    if ck.exists():
        c = torch.load(ck)
        head.load_state_dict(c["head"])
        opt.load_state_dict(c["opt"])
        epoch, trained, it = c["epoch"], c["trained_s"], c["it"]
        log(f"resumed from epoch {epoch}, {trained / 60:.1f} min of training already spent")
    if a.train_minutes:
        budget = a.train_minutes * 60.0
    else:
        budget = a.budget_minutes * 60.0 - ctx.spent("prepare", "features") - a.reserve_minutes * 60.0
    budget = max(budget, 30.0)
    bs = a.batch_size
    ipe = N // bs
    max_its = a.epochs * ipe
    log(f"train: budget {budget / 60:.1f} min, up to {a.epochs} epochs x {ipe} iters, batch {bs}")
    last_pck = float("nan")
    t_start = time.time() - trained
    done = False
    while epoch < a.epochs and not done:
        head.train()
        perm = torch.randperm(N)
        tl, nb = 0.0, 0
        for b in range(ipe):
            idx = perm[b * bs:(b + 1) * bs]
            elapsed = time.time() - t_start
            frac = max(elapsed / budget, it / max_its)
            if frac >= 1.0:
                done = True
                break
            lr = a.lr * (min(1.0, (it + 1) / 200)) * (0.01 + 0.99 * 0.5 * (1 + math.cos(math.pi * frac)))
            for g in opt.param_groups:
                g["lr"] = lr
            tgt = make_targets(kps[idx], vis[idx]).to(dev)
            pred = head(feats[idx].to(dev).float())
            w = vis[idx].to(dev)[..., None, None] * (1.0 + 4.0 * tgt)  # up-weight the small peak area
            loss = (w * (pred - tgt) ** 2).mean() * 100.0
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
            tl += loss.item()
            nb += 1
            it += 1
        epoch += 1
        trained = time.time() - t_start
        if nb:
            head.cpu()
            meta_v, po, conf = predict_val_from_features(ctx, head)
            head.to(dev)
            r = evaluate_preds(po, conf, meta_v, {})["all"]
            last_pck = r["pck@0.05"]
            log(f"epoch {epoch}  loss {tl / nb:.4f}  lr {lr:.2e}  val PCK@0.05 {last_pck * 100:.1f}%  "
                f"trained {trained / 60:.1f}/{budget / 60:.1f} min")
        head.cpu()
        torch.save({"head": head.state_dict(), "opt": opt.state_dict(), "epoch": epoch, "trained_s": trained, "it": it}, ck)
        head.to(dev)
    head.cpu()
    torch.save({"head": head.state_dict(), "epoch": epoch, "train_images": int(N), "train_minutes": trained / 60,
                "iterations": it}, ctx.p("head_final.pt"))
    ctx.p("train.done").write_text("ok")
    ctx.add_spent("train", trained - ctx.spent("train"))
    log(f"train done: {epoch} epochs, {it} iterations, {trained / 60:.1f} min")


# ---------------------------------------------------------------------------------------------
# Stage 4: eval
# ---------------------------------------------------------------------------------------------
def load_head(ctx):
    import torch

    _, Head, _ = build_models()
    head = Head()
    c = torch.load(ctx.p("head_final.pt"))
    head.load_state_dict(c["head"])
    head.eval()
    return head, c


def stage_eval(ctx: Ctx):
    import torch

    torch.set_num_threads(ctx.args.threads or os.cpu_count())
    head, c = load_head(ctx)
    meta, po, conf = predict_val_from_features(ctx, head)
    res = evaluate_preds(po, conf, meta, group_names(ctx.args))
    res["_train"] = {k: c[k] for k in ("epoch", "train_images", "train_minutes", "iterations")}
    (ctx.out / "eval.json").write_text(json.dumps(res, indent=2))
    md = table_md({k: v for k, v in res.items() if not k.startswith("_")})
    (ctx.out / "eval_table.md").write_text(md)
    print(md)


# ---------------------------------------------------------------------------------------------
# Stage 5: export + verify + model card
# ---------------------------------------------------------------------------------------------
def sha256(p: Path):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for ch in iter(lambda: f.read(1 << 20), b""):
            h.update(ch)
    return h.hexdigest()


def stage_export(ctx: Ctx):
    import torch
    import onnx
    import onnxruntime as ort

    torch.set_num_threads(ctx.args.threads or os.cpu_count())
    _, _, Full = build_models()
    backbone = get_backbone(ctx)
    head, c = load_head(ctx)
    model = Full(backbone, head).eval()
    dummy = torch.zeros(1, 3, IMG, IMG)
    f32, f16 = ctx.out / "animal-pose-vits14.onnx", ctx.out / "animal-pose-vits14-fp16.onnx"
    log("exporting ONNX (opset 17)")
    kw = dict(opset_version=17, input_names=["input"], output_names=["heatmaps"])
    try:
        torch.onnx.export(model, dummy, str(f32), dynamo=False, **kw)
    except TypeError:
        torch.onnx.export(model, dummy, str(f32), **kw)
    m = onnx.load(str(f32))
    onnx.checker.check_model(m)
    onnx.save(m, str(f32))  # single file, weights embedded

    # fp16 variant (weights fp16, float32 inputs/outputs kept)
    from onnxconverter_common import float16

    m16 = float16.convert_float_to_float16(onnx.load(str(f32)), keep_io_types=True)
    onnx.save(m16, str(f16))

    # verification on real validation crops
    crops = np.load(ctx.p("crops_val.npy"), mmap_mode="r")
    n = min(8, len(crops))
    x = to_input(np.asarray(crops[:n]))
    with torch.inference_mode():
        ref = torch.cat([model(x[i:i + 1]) for i in range(n)]).numpy()
    verify = {}
    for name, path, tol in (("fp32", f32, 1e-3), ("fp16", f16, 0.15)):
        try:
            sess = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
            got = np.concatenate([sess.run(None, {"input": x[i:i + 1].numpy()})[0] for i in range(n)])
            diff = float(np.abs(got - ref).max())
            kp_ref, _ = decode(ref)
            kp_got, _ = decode(got)
            kdiff = float(np.abs(kp_ref - kp_got).max())
            verify[name] = {"max_abs_heatmap_diff": diff, "max_keypoint_diff_px_of_224": kdiff, "tolerance": tol,
                            "ok": bool(diff <= tol), "output_shape": list(got.shape)}
        except Exception as e:  # fp16 kernels may be missing on some CPU builds
            verify[name] = {"ok": False, "error": str(e)[:300]}
        log(f"verify {name}: {verify[name]}")
    if not verify["fp32"]["ok"]:
        sys.exit("ONNX fp32 output does not match PyTorch")
    # cached-feature path vs full model (fp16 feature cache is the only difference)
    meta_v = dict(np.load(ctx.p("meta_val.npz")))
    feats = np.memmap(ctx.p("feats_val.f16"), dtype=np.float16, mode="r", shape=(len(meta_v["kps"]), GRID * GRID, DIM))
    with torch.inference_mode():
        cached = head(torch.from_numpy(np.array(feats[:n])).float()).numpy()
    verify["cached_features_vs_full_model_max_diff"] = float(np.abs(cached - ref).max())

    # latency of the fp32 file on this machine (CPU, batch 1)
    sess = ort.InferenceSession(str(f32), providers=["CPUExecutionProvider"])
    xx = x[:1].numpy()
    sess.run(None, {"input": xx})
    t = time.time()
    for _ in range(5):
        sess.run(None, {"input": xx})
    verify["cpu_ms_per_image_fp32"] = (time.time() - t) / 5 * 1000
    (ctx.out / "verify.json").write_text(json.dumps(verify, indent=2))
    write_model_card(ctx, f32, f16, verify, c)


def write_model_card(ctx, f32, f16, verify, c):
    ev = json.loads((ctx.out / "eval.json").read_text()) if (ctx.out / "eval.json").exists() else {}
    tr = ev.get("_train", {})

    def row(g):
        r = ev.get(g)
        if not r:
            return f"| {g} | - | - | - | - | - |"
        return (f"| {g} | {r['n_animals']} | {r['pck@0.05'] * 100:.1f} | {r['pck@0.1'] * 100:.1f} | "
                f"{r['mAP'] * 100:.1f} | {r['AP50'] * 100:.1f} |")

    synth = ""
    if ctx.args.synthetic or ctx.args.random_backbone:
        synth = ("\n> **SMOKE-TEST BUILD**: made from synthetic data and/or a random (untrained) backbone. "
                 "Do not ship this file.\n")
    table = (ctx.out / "eval_table.md").read_text() if (ctx.out / "eval_table.md").exists() else "(run stage eval)"
    card = f"""# Animal pose (17 keypoints, cat / dog / four-legged animals)
{synth}
A small keypoint model trained by this repository (`scripts/animal-pose/`), from scratch on top of a frozen
DINOv2 backbone. Input: a crop of one animal. Output: 17 heatmaps. The animal must already be found (box or crop).

## Files

| file | bytes | SHA-256 |
|---|---:|---|
| `{f32.name}` | {f32.stat().st_size} | `{sha256(f32)}` |
| `{f16.name}` | {f16.stat().st_size} | `{sha256(f16)}` |

## Input / output

- Input `input`: float32 `[1, 3, 224, 224]`, RGB, values `(pixel/255 - mean) / std` with
  mean `{MEAN.tolist()}` and std `{STD.tolist()}` (ImageNet statistics, just numbers).
  Make the crop like training: take the animal's box, side = 1.25 x its longer side, centred on the box centre,
  pad with grey (124, 116, 104), resize to 224 x 224 (aspect kept).
- Output `heatmaps`: float32 `[1, 17, 56, 56]`. Keypoint k = position of the maximum of channel k
  (optionally shifted 0.25 px toward the larger neighbour). Crop pixel = (index + 0.5) x 4. The maximum value is a
  confidence. Undo the crop transform to get image coordinates.
- ONNX opset 17, static batch 1. The fp16 file keeps float32 inputs/outputs and stores weights in float16.
- Keypoint order (AP-10K): {", ".join(f"{i}={n}" for i, n in enumerate(KP_NAMES))}.
  When the image is mirrored swap left/right pairs {FLIP_PAIRS}.

## Training

- Data: AP-10K train split 1 only (labelled set), {tr.get('train_images', '?')} cached crops (originals + augmented copies:
  flip with left/right swap, scale 0.85-1.15, rotation +-20 deg, small shift).
- Backbone: DINOv2 ViT-S/14, frozen, official weights. Head: 1x1 conv, 3x3 conv, transposed conv, 3x3 conv, 1x1 conv
  and a bilinear resize to 56 x 56, trained with Adam and a weighted heatmap MSE loss for {tr.get('epoch', '?')} epochs
  ({tr.get('iterations', '?')} iterations, {tr.get('train_minutes', 0):.0f} min on CPU).
- No ImageNet, COCO, AIC or other pretrained pose weights were used; no non-commercial data or weights.

## Metrics (AP-10K val split 1, ground-truth boxes, keypoints in original image pixels)

| group | animals | PCK@0.05 | PCK@0.1 | OKS mAP | AP50 |
|---|---:|---:|---:|---:|---:|
{row('all')}
{row('cat')}
{row('dog')}

PCK is normalised by the longer side of the ground-truth box. Per-keypoint tables:

{table}

## Verification

```
{json.dumps(verify, indent=2)}
```

## Licenses and attribution

- **Dataset**: AP-10K, Yu, H., Xu, Y., Zhang, J., Zhao, W., Guan, Z., Tao, D., "AP-10K: A Benchmark for Animal Pose
  Estimation in the Wild", NeurIPS 2021 Datasets and Benchmarks Track. https://github.com/AlexTheBad/AP-10K .
  Released under the Creative Commons Attribution 4.0 International license (CC BY 4.0,
  https://creativecommons.org/licenses/by/4.0/). Changes made: images were cropped, resized and augmented, and used
  to train the model weights in this file. No dataset images are redistributed here.
- **Backbone**: DINOv2, Oquab et al., Meta AI, https://github.com/facebookresearch/dinov2 . Code and model weights are
  licensed under the Apache License 2.0. The ViT-S/14 weights are embedded (unchanged in value for the backbone) in the ONNX files.
- **This model** (head weights, export scripts): MIT, same as the app, with the attributions above kept with the file.
"""
    (ctx.out / "model_card.md").write_text(card)
    log(f"wrote {ctx.out / 'model_card.md'}")


# ---------------------------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--stage", default="all", help="all, or comma list of: " + ",".join(STAGES))
    ap.add_argument("--work-dir")
    ap.add_argument("--out-dir")
    ap.add_argument("--synthetic", action="store_true", help="tiny fake AP-10K-format dataset (smoke test)")
    ap.add_argument("--random-backbone", action="store_true", help="random ViT-S/14 weights, no download (smoke test)")
    ap.add_argument("--budget-minutes", type=float, default=300, help="total wall-clock budget over all stages")
    ap.add_argument("--reserve-minutes", type=float, default=15, help="kept for eval + export after training")
    ap.add_argument("--train-minutes", type=float, default=0, help="override the computed training time")
    ap.add_argument("--epochs", type=int, default=80, help="maximum epochs")
    ap.add_argument("--batch-size", type=int, default=64)
    ap.add_argument("--lr", type=float, default=1e-3)
    ap.add_argument("--aug-copies", type=int, default=2, help="augmented copies per training animal (plus the original)")
    ap.add_argument("--max-train-images", type=int, default=0)
    ap.add_argument("--max-val-images", type=int, default=0)
    ap.add_argument("--dataset-zip", help="use an already downloaded ap-10k.zip")
    ap.add_argument("--dataset-url", help="alternative direct URL of ap-10k.zip (tried before Google Drive)")
    ap.add_argument("--gdrive-id", default=GDRIVE_ID)
    ap.add_argument("--keep-zip", action="store_true")
    ap.add_argument("--keep-crops", action="store_true", help="keep train crops after feature extraction")
    ap.add_argument("--cat-names", default="cat,domestic cat")
    ap.add_argument("--dog-names", default="dog,domestic dog")
    ap.add_argument("--threads", type=int, default=0)
    ap.add_argument("--seed", type=int, default=0)
    args = ap.parse_args()

    import torch

    torch.set_num_threads(args.threads or os.cpu_count())
    ctx = Ctx(args)
    stages = STAGES if args.stage == "all" else [s.strip() for s in args.stage.split(",")]
    for s in stages:
        if s not in STAGES:
            sys.exit(f"unknown stage {s}")
    fns = {"prepare": stage_prepare, "features": stage_features, "train": stage_train, "eval": stage_eval, "export": stage_export}
    for s in stages:
        t0 = time.time()
        log(f"=== stage {s} ===")
        fns[s](ctx)
        if s in ("eval", "export"):
            ctx.add_spent(s, time.time() - t0)
        log(f"=== stage {s} done in {(time.time() - t0) / 60:.1f} min (total spent {ctx.spent(*STAGES) / 60:.1f} min) ===")


if __name__ == "__main__":
    main()
