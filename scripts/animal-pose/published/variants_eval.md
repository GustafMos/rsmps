# Animal pose variants: agreement with fp32 and speed

Data: COCO val2017, 500 animal boxes (cat, dog, horse, sheep, cow, elephant, bear, zebra, giraffe; longer side >= 64 px, not crowd; seeded sample of at most 500). COCO has no animal keypoints, so nothing here is accuracy against labels: it measures how far each variant's keypoints move from the fp32 model's. Crop is exactly train.py (GT box, 25% padding, scale 1). Distances are in units of the GT box's longer side; only keypoints where the fp32 heatmap peak is >= 0.3 count (6364 keypoints; cat 793, dog 780). Each cell: mean error / % within 0.05 / % within 0.1. Animals: cat 61, dog 63, all 500. ms/run = median of 20 runs, intra_op_num_threads=1, GitHub runner CPU.

## 1. Agreement with fp32

| variant | bytes | sha256 | all | cat | dog | ms/run |
|---|---|---|---|---|---|---|
| fp32 | 89744018 | 79112d48404c | 0.0000 / 100.0% / 100.0% | 0.0000 / 100.0% / 100.0% | 0.0000 / 100.0% / 100.0% | 90.3 |
| w16 | 45197382 | 56f3f8407c49 | 0.0002 / 100.0% / 100.0% | 0.0003 / 99.9% / 99.9% | 0.0001 / 99.9% / 100.0% | 90.1 |
| int8 | 23992116 | 63e70ac5f6be | 0.0447 / 85.1% / 90.1% | 0.0548 / 81.1% / 87.4% | 0.0387 / 87.6% / 92.1% | 61.0 |
| int8pc | 24199716 | 19ac7d431e8a | 0.0283 / 90.7% / 93.8% | 0.0329 / 88.0% / 92.6% | 0.0240 / 93.3% / 95.1% | 61.5 |
| int8pc-rr | 24199716 | 7f4ff228308d | 0.0375 / 87.4% / 91.9% | 0.0482 / 82.8% / 89.2% | 0.0318 / 90.6% / 94.2% | 61.0 |
| int8pc-mm | 26340654 | 6c2accb39370 | 0.0257 / 92.0% / 94.4% | 0.0331 / 89.2% / 93.2% | 0.0220 / 92.6% / 95.1% | 44.7 |

Best int8 variant (within 0.05, then within 0.1, then speed): **int8pc-mm**. Best non-fp32 variant: **w16**. The shipped file `public/models/animal-pose-vits14-int8pc.onnx` is the **int8pc-mm** variant, whatever its name.

## 2. Flip test (crop + mirrored crop, left/right channels swapped, heatmaps averaged)

Agreement with plain fp32. Peak change = mean change of the heatmap peak (confidence) over all 17 keypoints, flip minus plain, for the same model (rough proxy; averaging two heatmaps usually lowers peaks a little when the two disagree).

| model | all | cat | dog | peak plain -> flip (change) |
|---|---|---|---|---|
| fp32 + flip | 0.0375 / 86.3% / 91.8% | 0.0430 / 81.2% / 89.3% | 0.0313 / 89.5% / 94.1% | 0.587 -> 0.527 (-0.061) |
| w16 + flip | 0.0375 / 86.2% / 91.8% | 0.0429 / 81.2% / 89.3% | 0.0313 / 89.4% / 94.1% | 0.587 -> 0.527 (-0.061) |

## 3. Box sensitivity (fp32)

Reference is fp32 on the GT box. Cells as above.

| test | all | cat | dog |
|---|---|---|---|
| jittered GT box (each side scale 0.8-1.3, centre shift up to 10%) | 0.0910 / 61.4% / 78.8% | 0.0904 / 57.1% / 76.8% | 0.0760 / 66.2% / 83.8% |
| box from fp32's own confident keypoints (>= 0.3), padded 15% of longer side each side, one step (498 animals with >= 2 such keypoints) | 0.0906 / 61.4% / 78.6% | 0.0928 / 57.1% / 75.4% | 0.0790 / 67.1% / 83.3% |
| same, repeated a second time from the new keypoints | 0.1020 / 58.0% / 75.9% | 0.0854 / 58.1% / 77.7% | 0.0838 / 61.7% / 81.5% |

Full sha256:

- fp32: `79112d48404c09de909c0fcaefa0b41d8575b940c2c5be495e4e06434bee9e78`
- w16: `56f3f8407c4941cdd7981e5fad355e8dce1b69f52aee9481aff57567a5f4903b`
- int8: `63e70ac5f6be6d6f1cdfe04f20213d61d6506c52f09ff7bbb3985328eab128b8`
- int8pc: `19ac7d431e8a72465d70c3540d62c6eb577f16a79d02657b06b42788305d83b2`
- int8pc-rr: `7f4ff228308d9e2c950857d82f157140db3e094618bbc2601eef6b4fc9eefc6b`
- int8pc-mm: `6c2accb39370ba023d6fab043b60fbce6c92b6c1b53bea27cfeae5a3d48e5fe8`
