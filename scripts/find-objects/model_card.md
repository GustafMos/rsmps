# Model: RF-DETR-Seg Nano (object outlines)

- Source: Roboflow RF-DETR (https://github.com/roboflow/rf-detr), model `RFDETRSegNano`, COCO-pretrained.
- License: Apache-2.0 (https://github.com/roboflow/rf-detr/blob/develop/LICENSE).
- rfdetr version: 1.13.2
- Export: `RFDETRSegNano().export(output_dir=..., opset_version=17, batch_size=1, format="onnx")`, native square input 312 x 312, fixed batch of 1.
- Precision shipped: float16 weights, float32 compute
- File: `rf-detr-seg-nano.onnx`, 70023258 bytes
- sha256: `753d839278734fe92f664e1c62136881af5f5c7fb9142d8699a1e1dc787cadef`
- Exported: 2026-12-14
- float16 check vs float32 (synthetic images): worst box difference 0.00036, worst score difference 0.00134

## Inputs

| name | shape | type |
| --- | --- | --- |
| `input` | `[1, 3, 312, 312]` | `tensor(float)` |

## Outputs

| name | shape | type |
| --- | --- | --- |
| `dets` | `[1, 100, 4]` | `tensor(float)` |
| `labels` | `[1, 100, 91]` | `tensor(float)` |
| `masks` | `[1, 100, 78, 78]` | `tensor(float)` |

Output shapes for one run: `{'dets': [1, 100, 4], 'labels': [1, 100, 91], 'masks': [1, 100, 78, 78]}`
