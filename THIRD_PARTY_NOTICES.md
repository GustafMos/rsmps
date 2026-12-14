# Third-party notices

RSMPS's own source is MIT licensed (see `LICENSE`). The project depends on the following packages and external programs. Their licenses apply to their respective code and binaries.

## Runtime dependencies

| Package | Version | License | Project |
| --- | --- | --- | --- |
| mediabunny | ^1.65.2 | MPL-2.0 | <https://github.com/Vanilagy/mediabunny> |
| hls.js | ^1.7.4 | Apache-2.0 | <https://github.com/video-dev/hls.js> |
| react | ^19.1.0 | MIT | <https://github.com/facebook/react> |
| react-dom | ^19.1.0 | MIT | <https://github.com/facebook/react> |
| fflate | ^0.8.2 | MIT | <https://github.com/101arrowz/fflate> |
| sharp | ^0.35.5 | Apache-2.0 | <https://github.com/lovell/sharp> |
| onnxruntime-web | 1.31.1 | MIT | <https://github.com/microsoft/onnxruntime> |
| @dimforge/rapier3d-deterministic-compat | ^0.21.0 | Apache-2.0 | <https://github.com/dimforge/rapier.js> |
| @mediapipe/tasks-vision | 1.3.0 | Apache-2.0 | <https://github.com/google-ai-edge/mediapipe> |
| @modelcontextprotocol/sdk | ^1.32.2 | MIT | <https://github.com/modelcontextprotocol/typescript-sdk> |
| zod | ^4.6.7 | MIT | <https://github.com/colinhacks/zod> |
| electron-updater | ^6.8.11 | MIT | <https://github.com/electron-userland/electron-builder> |

Copyright holders of the packages above that need them named: react and react-dom, Copyright (c) Meta Platforms, Inc. and affiliates; fflate, Copyright (c) 2026 Arjun Barrett; hls.js, Copyright (c) 2017 Dailymotion (Apache-2.0); electron-updater, Copyright (c) 2015 Loopline Systems. The other packages' notices are in their own distributions.

`sharp` bundles libvips, which is LGPL-2.1-or-later. See the sharp and libvips distributions for their notices and source links.

The desktop app is built on **Electron** ^45.3.2 (MIT, <https://github.com/electron/electron>), which bundles Chromium and ships `LICENSES.chromium.html` with the app.

### Mediabunny (MPL-2.0)

Mediabunny is used unmodified as a dependency. Its source is available at the link above. MPL-2.0 is file-level copyleft: it does not relicense RSMPS's own files. If you modify Mediabunny files and distribute them, you must make those modified files available under MPL-2.0.

### ONNX Runtime Web (MIT)

ONNX Runtime Web runs the optional AI Depth model. Its JavaScript and WebAssembly files are copied unmodified into the build under `ort/` and are loaded only when AI Depth is used.

```
MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Bundled AI model

| Model | License | Source |
| --- | --- | --- |
| YuNet face detector (`face_detection_yunet_2026may.onnx`, 229,738 bytes, SHA-256 `ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0`), from the OpenCV Zoo | MIT | <https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet> (<https://huggingface.co/opencv/face_detection_yunet>) |
| Pose landmarker, full (`pose_landmarker_full.task`, 9,398,198 bytes, SHA-256 `4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad`), from Google's published MediaPipe models (float16, `latest`) | Apache-2.0 | <https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker> (<https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task>) |
| EfficientDet-Lite0 object detector (`efficientdet_lite0.tflite`, 4,602,795 bytes, SHA-256 `0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb`), from Google's published MediaPipe models (int8, `latest`) | Apache-2.0 | <https://ai.google.dev/edge/mediapipe/solutions/vision/object_detector> (<https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/latest/efficientdet_lite0.tflite>) |
| RF-DETR-Seg Nano object and outline model (`rf-detr-seg-nano.onnx`, 70,023,258 bytes, SHA-256 `753d839278734fe92f664e1c62136881af5f5c7fb9142d8699a1e1dc787cadef`), an ONNX export of Roboflow's RF-DETR (trained on COCO) | Apache-2.0 | <https://github.com/roboflow/rf-detr> (release copy and model card: <https://github.com/GustafMos/rsmps/releases/tag/models-rf-detr-seg-nano-1>) |
| Animal pose model (`animal-pose-vits14-int8pc.onnx`, 26,340,654 bytes, SHA-256 `6c2accb39370ba023d6fab043b60fbce6c92b6c1b53bea27cfeae5a3d48e5fe8`, trained by the RSMPS project with `scripts/animal-pose/`) | Weights: CC BY 4.0 data (AP-10K) on Apache-2.0 DINOv2; training code MIT | <https://github.com/AlexTheBad/AP-10K> |

YuNet: Copyright (c) 2020 Shiqi Yu (libfacedetection.train, <https://github.com/ShiqiYu/libfacedetection.train>), MIT License, as published in the OpenCV Zoo. This small file IS part of RSMPS (`models/` next to the app, from `public/models/`) so Detect Faces works as soon as it is added. It runs on your own computer, with the ONNX Runtime Web files above, and nothing is uploaded. The file is the same network as `face_detection_yunet_2023mar.onnx` with its fixed size replaced by a variable one.

Pose landmarker and `@mediapipe/tasks-vision` 1.3.0: Copyright Google LLC, Apache License 2.0 (<https://github.com/google-ai-edge/mediapipe>). The model file (`models/`, from `public/models/`) and the package's WebAssembly (`mediapipe/`: `vision_wasm_internal.js` and `.wasm`, about 15 MB) ship with RSMPS and are loaded only when a Body Pose node is used; the package's JavaScript is a separate lazily loaded chunk. They run on your own computer (graphics card where available, otherwise the processor) and nothing is uploaded. Used by the Body Pose node.

Face landmarker (`face_landmarker.task`, float16, 3,758,596 bytes, SHA-256 `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`): Copyright Google LLC, Apache License 2.0 (MediaPipe face landmarker model card; <https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task>). It ships with RSMPS (`models/`, from `public/models/`) and is loaded only when a Face Capture node is used, with the same `@mediapipe/tasks-vision` package and WebAssembly as above (one copy, shared). It runs on your own computer and nothing is uploaded. Used by the Face Capture node. The file is checked against the SHA-256 above when it is loaded.

Selfie segmenter (`selfie_segmenter.tflite`, float16, 249,537 bytes, SHA-256 `191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b`): Copyright Google LLC, Apache License 2.0 (MediaPipe image segmenter model card, <https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter>; <https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite>). It ships with RSMPS (`models/`, from `public/models/`) and is loaded only when a Person Mask node is used, with the same `@mediapipe/tasks-vision` package and WebAssembly as above (one copy, shared). It runs on your own computer and nothing is uploaded. Used by the Person Mask node. The file is checked against the SHA-256 above when it is loaded.

EfficientDet-Lite0 (`efficientdet_lite0.tflite`, int8, 4,602,795 bytes, SHA-256 `0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb`): Copyright Google LLC, Apache License 2.0 (MediaPipe object detector model card, <https://ai.google.dev/edge/mediapipe/solutions/vision/object_detector>; trained on COCO). It ships with RSMPS (`models/`, from `public/models/`) and is loaded only when an Animal Pose node is used, with the same `@mediapipe/tasks-vision` package and WebAssembly as above (one copy, shared). It finds the box around each cat, dog or other four-legged animal. It runs on your own computer and nothing is uploaded. The file is checked against the SHA-256 above when it is loaded.

Animal pose model (`animal-pose-vits14-int8pc.onnx`, and the same network as `animal-pose-vits14-w16.onnx`, 45,197,382 bytes, SHA-256 `56f3f8407c4941cdd7981e5fad355e8dce1b69f52aee9481aff57567a5f4903b`, used on the graphics card): trained by the RSMPS project (`scripts/animal-pose/`) to find 17 body points on a cropped animal. It was trained on the AP-10K dataset, Copyright the AP-10K authors (Hang Yu, Yufei Xu, Jing Zhang, Wei Zhao, Ziyu Guan, Dacheng Tao, "AP-10K: A Benchmark for Animal Pose Estimation in the Wild", NeurIPS 2021 Datasets and Benchmarks), licensed CC BY 4.0 (<https://creativecommons.org/licenses/by/4.0/>, <https://github.com/AlexTheBad/AP-10K>); the dataset's images are not included, only a model trained on them; changes were made (the model learned from the annotations). Its backbone is DINOv2 ViT-S/14, Copyright Meta Platforms, Inc. and affiliates, Apache License 2.0 (<https://github.com/facebookresearch/dinov2>), whose weights are embedded in the file. It ships with RSMPS (`models/`) and is loaded only when an Animal Pose node is used, with onnxruntime-web (MIT). It runs on your own computer and nothing is uploaded. Used by the Animal Pose node.

## Bundled animation data

| Data | License | Source |
| --- | --- | --- |
| Universal Animation Library (Standard), by Quaternius, converted to `public/animations/quaternius-ual.bin` and `quaternius-ual.json` (about 0.4 MB) | CC0 1.0 Universal (public domain dedication) | <https://opengameart.org/content/universal-animation-library> |

The 43 moves of the Animation and Walk and Run nodes (walk, jog, sprint, jump, crouch, sit, punch, sword, spell, swim, dance and more) are the animations of the Quaternius Universal Animation Library, "Models by @Quaternius", released under CC0 1.0 (<https://creativecommons.org/publicdomain/zero/1.0/>). No attribution is required; it is given here as a courtesy. RSMPS ships only body-point positions sampled from the animations (`scripts/animations/convert.ts`), not the original model or its mannequin. The data is read when a move is first used and nothing is uploaded.

## Bundled font

| Font | License | Source |
| --- | --- | --- |
| Pixeloid Sans (`public/fonts/PixeloidSans-Bold.ttf`), Copyright © 2020-2023 GGBotNet, Reserved Font Name "Pixeloid" | SIL Open Font License 1.1 (full text in `public/fonts/Pixeloid-License.txt`, next to the font) | <https://ggbot.net/fonts/> |

The interface (`src/ui/tokens.css`) and the game player use this font.

## Ported code

The Tree node's branch-growing algorithm is ported to TypeScript from **ez-tree** 1.1.0 by Daniel Greenheck (MIT, <https://github.com/dgreenheck/ez-tree>). ez-tree's bark and leaf textures are not used. The full MIT text is also kept in the header of `src/engine/lib/environment/tree-gen.ts`.

```
MIT License

Copyright (c) 2024 Daniel Greenheck

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

```

## Built-in skies

| File (`public/skies/`) | License | Source |
| --- | --- | --- |
| blouberg_sunrise_2_1k.hdr | CC0 | <https://polyhaven.com/a/blouberg_sunrise_2> |
| moonless_golf_1k.hdr | CC0 | <https://polyhaven.com/a/moonless_golf> |
| pedestrian_overpass_1k.hdr | CC0 | <https://polyhaven.com/a/pedestrian_overpass> |
| quarry_01_1k.hdr | CC0 | <https://polyhaven.com/a/quarry_01> |
| spruit_sunrise_1k.hdr | CC0 | <https://polyhaven.com/a/spruit_sunrise> |
| venice_sunset_1k.hdr | CC0 | <https://polyhaven.com/a/venice_sunset> |

These six 1k HDRIs are by Poly Haven (<https://polyhaven.com>), released as CC0 (public domain). They are used by the Sky node.

## Android

The Android app is a thin wrapper made with Google's Bubblewrap. It uses **Android Browser Helper** 2.8.0 (Apache-2.0, <https://github.com/GoogleChrome/android-browser-helper>).

## Optional AI models (not included, downloaded only on request)

| Model | License | Source |
| --- | --- | --- |
| Depth Anything V2 Small (ONNX export by onnx-community, pinned revision `4472b7362082ad9968fee890ca0f1e5aca36b93d`) | Apache-2.0 | <https://huggingface.co/onnx-community/depth-anything-v2-small> |
| AdaIN style transfer, encoder and decoder (`adain-vgg.onnx`, `adain-decoder.onnx`; weights of naoto0804/pytorch-AdaIN, ONNX export by axinc-ai/ailia-models, pinned revision `ca79d77e034b14bb99a4b2a6e3670c70cbcfb679`) | MIT | <https://huggingface.co/Bildaro/lintabsort-aidan> |
| SlimSAM-77-uniform, picture reader and mask maker (`onnx/vision_encoder_fp16.onnx`, `onnx/prompt_encoder_mask_decoder_fp16.onnx`; ONNX export by Xenova, pinned revision `5850ab45f587c112167512ffef949107115e26a0`) | Apache-2.0 | <https://huggingface.co/Xenova/slimsam-77-uniform> |

Depth Anything V2 Small © the Depth Anything authors, Apache-2.0 (<https://huggingface.co/depth-anything/Depth-Anything-V2-Small>). The model file is not part of RSMPS, is never bundled and is never downloaded unless you press Download in Plugins > AI models. It runs on your own computer and nothing is uploaded. The larger Depth Anything V2 models (Base, Large, Giant) are licensed CC-BY-NC and are deliberately not offered.

AdaIN style transfer (Xun Huang and Serge Belongie, "Arbitrary Style Transfer in Real-time with Adaptive Instance Normalization", 2017): weights © 2018 Naoto Inoue, MIT (<https://github.com/naoto0804/pytorch-AdaIN>). The encoder is the first layers of VGG-19 © Visual Geometry Group, University of Oxford, whose original weights were published under CC BY 4.0. Used by the AI Style Transfer node; the two files are not part of RSMPS, are never bundled and are never downloaded unless you press Download (in the node's panel or in Plugins > AI models).

SlimSAM-77 © the SlimSAM authors (based on Segment Anything by Meta AI), Apache-2.0; ONNX export by Xenova (<https://github.com/czg1225/SlimSAM>). Used by the AI Mask node; the two files are not part of RSMPS, are never bundled and are never downloaded unless you press Download (in the node's panel or in Plugins > AI models). They run on your own computer and nothing is uploaded.

## Optional add-on programs for Splat from Video and Track Camera (desktop app)

| Program | Version | License | Project |
| --- | --- | --- | --- |
| COLMAP (Windows no-CUDA, Windows CUDA, macOS arm64 builds) | 4.2.1 | BSD-3-Clause; the release archives also contain third-party libraries under their own licences (Qt LGPL-3.0, Boost, Ceres, OpenImageIO, ONNX Runtime; NVIDIA CUDA runtime in the CUDA build) | <https://colmap.github.io/license.html> |
| Brush | 0.3.0 | Apache-2.0 | <https://github.com/ArthurBrussee/brush> |

Neither program is part of RSMPS or bundled with it. They are downloaded from their GitHub releases only when the user presses Install in Plugins > Official add-ons (pinned URL, size and SHA-256; the licence is shown first), or the user locates a copy they already have. They run as **separate executables** started with argument arrays (`child_process.spawn`, no shell); nothing is linked into RSMPS's MIT code. Track Camera uses COLMAP only (no Brush). Not used, for licence reasons: the INRIA 3DGS reference code (non-commercial), OpenSplat (AGPL), gsplat (needs Python / PyTorch), VGGT / MASt3R (gated or non-commercial weights).

## Optional add-on program for video export (desktop app)

On Windows the FFmpeg add-on can download Gyan Doshi's FFmpeg "essentials" build 9.0.2 (<https://github.com/GyanD/codexffmpeg>), GPL-3.0-or-later (it includes GPL libraries such as x264 and x265). It is downloaded only when the user asks, checked against a pinned SHA-256, and never bundled. RSMPS runs it as a separate executable for the FFmpeg export formats, HAP conversion and Go live streaming. On other systems the user installs or locates their own FFmpeg.

## Optional dependency (CLI video)

| Package | Version | License | Project |
| --- | --- | --- | --- |
| @ffmpeg-installer/ffmpeg | ^1.1.0 | LGPL-2.1 (wrapper) | <https://github.com/kribblo/node-ffmpeg-installer> |
| @ffmpeg-installer/win32-x64 | platform binary | GPLv3 | <https://ffmpeg.org/> |
| @ffmpeg-installer/darwin-x64 / linux-x64 etc. | platform binary | see package | <https://ffmpeg.org/> |

The optional ffmpeg binary is a **separate executable** invoked via `child_process.spawn`; it is not linked into or combined with RSMPS's MIT code. Some platform builds (including the Windows build) are GPLv3. If you redistribute a package that includes these binaries, comply with the GPL: include the license text and provide the corresponding source, or remove the optional dependency and use a system ffmpeg (`FFMPEG_PATH`).

The browser studio does **not** require ffmpeg; it uses WebCodecs through Mediabunny.

## Development dependencies

| Package | License |
| --- | --- |
| @types/node | MIT |
| @types/react | MIT |
| @types/react-dom | MIT |
| @vitejs/plugin-react | MIT |
| tsx | MIT |
| typescript | Apache-2.0 |
| vite | MIT |
| vitest | MIT |
| esbuild | MIT |
| electron | MIT |
| electron-builder | MIT |
| ws | MIT |
| @types/ws | MIT |
| selfsigned | MIT |
| jsqr | Apache-2.0 |
| webgpu (headless WebGPU for tests) | MIT |
| @webgpu/types | BSD-3-Clause |

Copyright holders: ws, Copyright (c) 2011 Einar Otto Stangvik, (c) 2013 Arnout Kazemier and contributors, (c) 2016 Luigi Pinca and contributors; selfsigned, Copyright (c) 2013 José F. Romaniello.

The Crowd Cameras relay (`crowd-relay/`) has one development dependency, wrangler (MIT OR Apache-2.0), the tool that puts the relay on the user's own Cloudflare account. The relay runs on the user's own Cloudflare Workers account and can optionally use Cloudflare's TURN service (`crowd-relay/src/worker.ts`). These are services, not code shipped with RSMPS.

Build and publishing tools: CI downloads itch.io's butler to upload builds; it is not shipped. The Python scripts that train the animal pose model (`scripts/animal-pose/requirements.txt`: PyTorch, torchvision, NumPy, Pillow, ONNX, onnxscript, ONNX Runtime, onnxconverter-common, gdown) are for development only. Nothing from them ships except the trained model.

## Windows virtual camera (desktop app, Windows only)

The "RSMPS Camera" virtual webcam is built from the following, compiled in the release workflow and shipped as `rsmps-camera.dll` and `rsmps-camera.exe`:

- **softcam** by tshino, MIT licence, https://github.com/tshino/softcam (a DirectShow virtual camera library). Copyright (c) 2020 tshino. Pinned to one commit; RSMPS changes only its device name and CLSID.
- **DirectShow BaseClasses** (Microsoft Windows SDK sample, MIT licence), included in softcam. Copyright (c) Microsoft Corporation.

The MIT licence text is the same as in LICENSE of this repository, with the holders named above.

## Runtime environment

- Node.js is licensed under the MIT license and additional notices.
- Chromium/Firefox/Safari provide the WebCodecs, Canvas and Web Audio APIs used by the studio.

## Attribution in the app

The About dialog in RSMPS and `CREDITS.md` list the inspirations. The desktop app ships a `THIRD_PARTY_LICENSES.txt`, built from the production dependencies plus this file.

If you believe something is missing or incorrectly attributed, please open an issue.
