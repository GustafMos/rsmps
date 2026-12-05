# Animal pose model (cat / dog / four-legged), trained by us

Goal: our own license-clean 17-keypoint animal model for the app, so nothing non-commercial ships in the MIT app.

## What it does

1. `prepare`: downloads AP-10K (Google Drive, `gdown`), crops every annotated animal (box + 25 % padding, square,
   224x224) and caches 2 augmented copies of each training animal (flip with left/right swap, scale, rotation, shift).
2. `features`: runs the **frozen** DINOv2 ViT-S/14 once and caches the 16x16x384 patch features (float16).
3. `train`: trains a small conv/deconv head (about 0.4 M parameters) on the cached features with Adam. Time-boxed:
   the cosine learning-rate schedule follows the time budget.
4. `eval`: PCK@0.05, PCK@0.1, OKS mAP on the AP-10K val split (ground-truth boxes), per keypoint, for all / cat / dog.
5. `export`: one ONNX (backbone + head), fp32 and fp16, opset 17, input `[1,3,224,224]` ImageNet-normalised,
   output `[1,17,56,56]` heatmaps. Checked against PyTorch with onnxruntime. Writes `model_card.md`.

Every stage resumes from its cached output in `scripts/animal-pose/work/` (git-ignored; the dataset is never committed).
Results land in `scripts/animal-pose/out/`.

## Run it on GitHub Actions (free CPU, about 3 to 4 hours)

1. Open the Actions tab, pick **animal-pose-train**, press **Run workflow** (or push a change under
   `scripts/animal-pose/` to a `claude/**` branch).
2. When it is green, download the artifact **animal-pose-model** (kept 30 days): two `.onnx` files, `model_card.md`,
   `eval_table.md`.
3. Read `eval_table.md` (cat row first). If good, copy the fp16 or fp32 `.onnx` and `model_card.md` into
   `public/models/` and keep the attribution text from the card.

If Google Drive refuses the download (quota page), download `ap-10k.zip` yourself from the link in the
[AP-10K README](https://github.com/AlexTheBad/AP-10K#download) (Drive id `1-FNNGcdtAQRehYYkGY1y4wzFNg4iWNad`), put it
somewhere with a direct link (for example a release asset of a private repo you can pass a URL for, or any file host)
and run the workflow with the **dataset_url** input. Locally use `--dataset-zip /path/ap-10k.zip`.

## Run it on your own PC (faster with a GPU)

```
python -m venv .venv && source .venv/bin/activate
pip install -r scripts/animal-pose/requirements.txt          # CPU-only machine: see the note in that file
python scripts/animal-pose/train.py --stage all --budget-minutes 120
```

With a CUDA GPU the feature pass and the head training use it automatically (install a CUDA torch).
Single stages: `--stage prepare`, `--stage train,eval`, etc.
Useful flags: `--aug-copies 2`, `--epochs 80`, `--train-minutes N`, `--max-train-images 500` (quick trial).

## Smoke test (no downloads, about 20 seconds)

```
python scripts/animal-pose/train.py --stage all --synthetic --random-backbone --epochs 3 --train-minutes 1
```

Builds 50 fake images in AP-10K format and a random ViT-S/14, runs all five stages and checks the ONNX files. The
output is not a usable model (the card says so).

## Licenses (why this is safe for the MIT app)

- **AP-10K** annotations and images: CC BY 4.0 (stated in the official repo). Commercial use is allowed with
  attribution; the model card carries the attribution text. We do not redistribute the images. Caveat: the images were
  collected from the web by the AP-10K authors; we rely on their stated CC BY 4.0 license and have not checked every
  image's original license.
- **DINOv2** (code and weights): Apache-2.0. The ViT-S/14 definition in `train.py` is our own re-implementation that
  loads the official checkpoint (`dl.fbaipublicfiles.com/dinov2/dinov2_vits14/dinov2_vits14_pretrain.pth`); the
  weights are embedded in the ONNX files, so keep the Apache-2.0 notice with them.
- Not used: ImageNet-pretrained torchvision/timm weights, COCO/AIC-pretrained pose models, anything non-commercial.
  The ImageNet mean/std in the input spec are just three numbers.

## Notes

- Keypoint order (checked against the official README): left eye, right eye, nose, neck, root of tail, left shoulder,
  left elbow, left front paw, right shoulder, right elbow, right front paw, left hip, left knee, left back paw,
  right hip, right knee, right back paw. "Cat" is the AP-10K species named `cat`; the script prints the category
  names it finds, and `--cat-names` changes the match.
- The model needs the animal found first (a box). Crop the way the model card says.
