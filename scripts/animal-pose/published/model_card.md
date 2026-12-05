# Animal pose (17 keypoints, cat / dog / four-legged animals)

A small keypoint model trained by this repository (`scripts/animal-pose/`), from scratch on top of a frozen
DINOv2 backbone. Input: a crop of one animal. Output: 17 heatmaps. The animal must already be found (box or crop).

## Files

| file | bytes | SHA-256 |
|---|---:|---|
| `animal-pose-vits14.onnx` | 89744018 | `79112d48404c09de909c0fcaefa0b41d8575b940c2c5be495e4e06434bee9e78` |
| `animal-pose-vits14-fp16.onnx` | 44947889 | `e4c442e2aa156b13d39c1cc6ed29c52d918e0559986ae7544dbb66585ae7f8b3` |

## Input / output

- Input `input`: float32 `[1, 3, 224, 224]`, RGB, values `(pixel/255 - mean) / std` with
  mean `[0.48500001430511475, 0.4560000002384186, 0.4059999883174896]` and std `[0.2290000021457672, 0.2240000069141388, 0.22499999403953552]` (ImageNet statistics, just numbers).
  Make the crop like training: take the animal's box, side = 1.25 x its longer side, centred on the box centre,
  pad with grey (124, 116, 104), resize to 224 x 224 (aspect kept).
- Output `heatmaps`: float32 `[1, 17, 56, 56]`. Keypoint k = position of the maximum of channel k
  (optionally shifted 0.25 px toward the larger neighbour). Crop pixel = (index + 0.5) x 4. The maximum value is a
  confidence. Undo the crop transform to get image coordinates.
- ONNX opset 17, static batch 1. The fp16 file keeps float32 inputs/outputs and stores weights in float16.
- Keypoint order (AP-10K): 0=left_eye, 1=right_eye, 2=nose, 3=neck, 4=root_of_tail, 5=left_shoulder, 6=left_elbow, 7=left_front_paw, 8=right_shoulder, 9=right_elbow, 10=right_front_paw, 11=left_hip, 12=left_knee, 13=left_back_paw, 14=right_hip, 15=right_knee, 16=right_back_paw.
  When the image is mirrored swap left/right pairs [(0, 1), (5, 8), (6, 9), (7, 10), (11, 14), (12, 15), (13, 16)].

## Training

- Data: AP-10K train split 1 only (labelled set), 27366 cached crops (originals + augmented copies:
  flip with left/right swap, scale 0.85-1.15, rotation +-20 deg, small shift).
- Backbone: DINOv2 ViT-S/14, frozen, official weights. Head: 1x1 conv, 3x3 conv, transposed conv, 3x3 conv, 1x1 conv
  and a bilinear resize to 56 x 56, trained with Adam and a weighted heatmap MSE loss for 65 epochs
  (27403 iterations, 230 min on CPU).
- No ImageNet, COCO, AIC or other pretrained pose weights were used; no non-commercial data or weights.

## Metrics (AP-10K val split 1, ground-truth boxes, keypoints in original image pixels)

| group | animals | PCK@0.05 | PCK@0.1 | OKS mAP | AP50 |
|---|---:|---:|---:|---:|---:|
| all | 1272 | 66.3 | 84.5 | 55.5 | 88.5 |
| cat | 42 | 68.2 | 85.3 | 62.9 | 100.0 |
| dog | 110 | 71.8 | 88.8 | 66.5 | 92.2 |

PCK is normalised by the longer side of the ground-truth box. Per-keypoint tables:

### all  (1272 animals, 12427 labelled keypoints)
PCK@0.05 = 66.3%   PCK@0.1 = 84.5%   OKS mAP = 55.5   AP50 = 88.5   AP75 = 57.0   mean OKS = 0.772

| keypoint | n | PCK@0.05 | PCK@0.1 | mean error / bbox |
|---|---:|---:|---:|---:|
| left_eye | 1008 | 92.8 | 97.0 | 0.027 |
| right_eye | 1013 | 92.6 | 97.5 | 0.028 |
| nose | 1190 | 90.3 | 96.6 | 0.033 |
| neck | 1087 | 46.1 | 72.8 | 0.092 |
| root_of_tail | 643 | 56.8 | 81.0 | 0.086 |
| left_shoulder | 771 | 55.6 | 84.0 | 0.065 |
| left_elbow | 739 | 62.4 | 84.3 | 0.065 |
| left_front_paw | 705 | 61.1 | 79.3 | 0.085 |
| right_shoulder | 775 | 58.7 | 83.6 | 0.070 |
| right_elbow | 749 | 56.2 | 81.6 | 0.073 |
| right_front_paw | 717 | 66.7 | 82.3 | 0.078 |
| left_hip | 521 | 52.6 | 76.0 | 0.081 |
| left_knee | 510 | 63.1 | 82.9 | 0.071 |
| left_back_paw | 493 | 58.6 | 77.1 | 0.097 |
| right_hip | 501 | 53.1 | 78.6 | 0.079 |
| right_knee | 512 | 60.4 | 80.5 | 0.074 |
| right_back_paw | 493 | 59.0 | 79.1 | 0.085 |

### cat  (42 animals, 415 labelled keypoints)
PCK@0.05 = 68.2%   PCK@0.1 = 85.3%   OKS mAP = 62.9   AP50 = 100.0   AP75 = 66.9   mean OKS = 0.815

| keypoint | n | PCK@0.05 | PCK@0.1 | mean error / bbox |
|---|---:|---:|---:|---:|
| left_eye | 40 | 100.0 | 100.0 | 0.014 |
| right_eye | 40 | 100.0 | 100.0 | 0.013 |
| nose | 40 | 100.0 | 100.0 | 0.019 |
| neck | 38 | 57.9 | 78.9 | 0.069 |
| root_of_tail | 18 | 55.6 | 83.3 | 0.062 |
| left_shoulder | 30 | 33.3 | 73.3 | 0.096 |
| left_elbow | 30 | 60.0 | 76.7 | 0.087 |
| left_front_paw | 25 | 60.0 | 80.0 | 0.087 |
| right_shoulder | 26 | 65.4 | 80.8 | 0.066 |
| right_elbow | 26 | 57.7 | 80.8 | 0.093 |
| right_front_paw | 25 | 80.0 | 92.0 | 0.051 |
| left_hip | 11 | 27.3 | 63.6 | 0.156 |
| left_knee | 13 | 53.8 | 76.9 | 0.078 |
| left_back_paw | 13 | 53.8 | 76.9 | 0.079 |
| right_hip | 14 | 21.4 | 78.6 | 0.077 |
| right_knee | 13 | 53.8 | 76.9 | 0.096 |
| right_back_paw | 13 | 69.2 | 84.6 | 0.061 |

### dog  (110 animals, 1104 labelled keypoints)
PCK@0.05 = 71.8%   PCK@0.1 = 88.8%   OKS mAP = 66.5   AP50 = 92.2   AP75 = 73.6   mean OKS = 0.827

| keypoint | n | PCK@0.05 | PCK@0.1 | mean error / bbox |
|---|---:|---:|---:|---:|
| left_eye | 91 | 92.3 | 96.7 | 0.026 |
| right_eye | 95 | 93.7 | 96.8 | 0.025 |
| nose | 105 | 90.5 | 96.2 | 0.029 |
| neck | 99 | 51.5 | 80.8 | 0.067 |
| root_of_tail | 57 | 59.6 | 82.5 | 0.075 |
| left_shoulder | 67 | 65.7 | 92.5 | 0.046 |
| left_elbow | 62 | 75.8 | 90.3 | 0.051 |
| left_front_paw | 58 | 69.0 | 82.8 | 0.058 |
| right_shoulder | 68 | 64.7 | 89.7 | 0.054 |
| right_elbow | 68 | 75.0 | 89.7 | 0.063 |
| right_front_paw | 59 | 78.0 | 89.8 | 0.057 |
| left_hip | 42 | 52.4 | 78.6 | 0.079 |
| left_knee | 42 | 64.3 | 78.6 | 0.073 |
| left_back_paw | 40 | 72.5 | 87.5 | 0.093 |
| right_hip | 51 | 49.0 | 78.4 | 0.071 |
| right_knee | 50 | 66.0 | 92.0 | 0.052 |
| right_back_paw | 50 | 64.0 | 88.0 | 0.065 |


## Verification

```
{
  "fp32": {
    "max_abs_heatmap_diff": 1.093745231628418e-05,
    "max_keypoint_diff_px_of_224": 0.0,
    "tolerance": 0.001,
    "ok": true,
    "output_shape": [
      8,
      17,
      56,
      56
    ]
  },
  "fp16": {
    "max_abs_heatmap_diff": 0.010296136140823364,
    "max_keypoint_diff_px_of_224": 2.0,
    "tolerance": 0.15,
    "ok": true,
    "output_shape": [
      8,
      17,
      56,
      56
    ]
  },
  "cached_features_vs_full_model_max_diff": 0.0006232857704162598,
  "cpu_ms_per_image_fp32": 65.71192741394043
}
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
