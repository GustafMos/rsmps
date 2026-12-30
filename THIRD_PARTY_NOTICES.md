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

## Compiled into the live page translator

`public/live/rsmps-shaders.wasm` (loaded only while a live web page is exported, never part of an exported page) is built from `rust/shaders` and contains:

| Crate | Version | License | Project |
| --- | --- | --- | --- |
| naga | 31.0.1 | MIT OR Apache-2.0 (used under MIT) | <https://github.com/gfx-rs/wgpu> |
| serde, serde_json | 1.x | MIT OR Apache-2.0 (used under MIT) | <https://github.com/serde-rs/serde> |

naga is Copyright (c) 2025 the gfx-rs developers.

## Bundled AI model

| Model | License | Source |
| --- | --- | --- |
| YuNet face detector (`face_detection_yunet_2026may.onnx`, 229,738 bytes, SHA-256 `ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0`), from the OpenCV Zoo | MIT | <https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet> (<https://huggingface.co/opencv/face_detection_yunet>) |
| Pose landmarker, full (`pose_landmarker_full.task`, 9,398,198 bytes, SHA-256 `4eaa5eb7a98365221087693fcc286334cf0858e2eb6e15b506aa4a7ecdcec4ad`), from Google's published MediaPipe models (float16, `latest`) | Apache-2.0 | <https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker> (<https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task>) |
| Hand landmarker (`hand_landmarker.task`, 7,819,105 bytes, SHA-256 `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`), from Google's published MediaPipe models (float16, version 1) | Apache-2.0 | <https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker> (<https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task>) |
| Multiclass selfie segmenter (`selfie_multiclass_256x256.tflite`, 16,371,837 bytes, SHA-256 `c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0`), from Google's published MediaPipe models (float32, `latest`) | Apache-2.0 | <https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter> (<https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite>) |
| EfficientDet-Lite0 object detector (`efficientdet_lite0.tflite`, 4,602,795 bytes, SHA-256 `0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb`), from Google's published MediaPipe models (int8, `latest`) | Apache-2.0 | <https://ai.google.dev/edge/mediapipe/solutions/vision/object_detector> (<https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/latest/efficientdet_lite0.tflite>) |
| RF-DETR-Seg Nano object and outline model (`rf-detr-seg-nano.onnx`, 70,023,258 bytes, SHA-256 `753d839278734fe92f664e1c62136881af5f5c7fb9142d8699a1e1dc787cadef`), an ONNX export of Roboflow's RF-DETR (trained on COCO) | Apache-2.0 | <https://github.com/roboflow/rf-detr> (release copy and model card: <https://github.com/GustafMos/rsmps/releases/tag/models-rf-detr-seg-nano-1>) |
| Animal pose model (`animal-pose-vits14-int8pc.onnx`, 26,340,654 bytes, SHA-256 `6c2accb39370ba023d6fab043b60fbce6c92b6c1b53bea27cfeae5a3d48e5fe8`, trained by the RSMPS project with `scripts/animal-pose/`) | Weights: CC BY 4.0 data (AP-10K) on Apache-2.0 DINOv2; training code MIT | <https://github.com/AlexTheBad/AP-10K> |

YuNet: Copyright (c) 2020 Shiqi Yu (libfacedetection.train, <https://github.com/ShiqiYu/libfacedetection.train>), MIT License, as published in the OpenCV Zoo. This small file IS part of RSMPS (`models/` next to the app, from `public/models/`) so Detect Faces works as soon as it is added. It runs on your own computer, with the ONNX Runtime Web files above, and nothing is uploaded. The file is the same network as `face_detection_yunet_2023mar.onnx` with its fixed size replaced by a variable one.

Pose landmarker and `@mediapipe/tasks-vision` 1.3.0: Copyright Google LLC, Apache License 2.0 (<https://github.com/google-ai-edge/mediapipe>). The model file (`models/`, from `public/models/`) and the package's WebAssembly (`mediapipe/`: `vision_wasm_internal.js` and `.wasm`, about 15 MB) ship with RSMPS and are loaded only when a Body Pose node is used; the package's JavaScript is a separate lazily loaded chunk. They run on your own computer (graphics card where available, otherwise the processor) and nothing is uploaded. Used by the Body Pose node.

Face landmarker (`face_landmarker.task`, float16, 3,758,596 bytes, SHA-256 `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`): Copyright Google LLC, Apache License 2.0 (MediaPipe face landmarker model card; <https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task>). It ships with RSMPS (`models/`, from `public/models/`) and is loaded only when a Face Capture node is used, with the same `@mediapipe/tasks-vision` package and WebAssembly as above (one copy, shared). It runs on your own computer and nothing is uploaded. Used by the Face Capture node. The file is checked against the SHA-256 above when it is loaded.

Hand landmarker (`hand_landmarker.task`): Copyright Google LLC, Apache License 2.0 (MediaPipe hand landmarker model card). It ships with RSMPS (`models/`, from `public/models/`) and is loaded only when a Hand Tracking node is used, with the same `@mediapipe/tasks-vision` package and WebAssembly as above (one copy, shared). It runs on your own computer and nothing is uploaded. The file is checked against the SHA-256 above when it is loaded.

Selfie segmenter (`selfie_segmenter.tflite`, float16, 249,537 bytes, SHA-256 `191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b`): Copyright Google LLC, Apache License 2.0 (MediaPipe image segmenter model card, <https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter>; <https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite>). It ships with RSMPS (`models/`, from `public/models/`) and is loaded only when a Person Mask node is used, with the same `@mediapipe/tasks-vision` package and WebAssembly as above (one copy, shared). It runs on your own computer and nothing is uploaded. Used by the Person Mask node. The file is checked against the SHA-256 above when it is loaded.

Multiclass selfie segmenter (`selfie_multiclass_256x256.tflite`, float32, 16,371,837 bytes, SHA-256 `c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0`): Copyright Google LLC, Apache License 2.0 (model card, <https://storage.googleapis.com/mediapipe-assets/Model%20Card%20Multiclass%20Segmentation.pdf>; <https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite>), unmodified. It ships with RSMPS (`models/`, from `public/models/`) and is loaded only when a Person Mask node has Quality set to Better, with the same `@mediapipe/tasks-vision` package and WebAssembly. It runs on your own computer and nothing is uploaded. The file is checked against the SHA-256 above when it is loaded.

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

The Neural cloth solver (the **Solver** setting of Flag, Cape and Cloth) is ported to TypeScript and WGSL from **NeDO**, the Neural Deformable Optimizer (<https://github.com/zhojyu/nedo>, commit `7fdfb8c074c44d8257089f992e37cb431ed58933`), Copyright the NeDO authors (Jingyu Zhou, Chenyang Zhou, Junjie Cao, Miles Macklin, Anka He Chen), licensed under the Apache License 2.0. The ported files are in `src/engine/lib/cloth/neural/` (`pt.ts`, `model.ts`, `energy.ts`, `network.ts`, `cpu.ts`, `wgsl.ts`, `gpu.ts`) and `scripts/nedo/`; each says so in its header. They were changed: translated from Python, Warp and Triton to TypeScript and WebGPU, restructured to run in the browser, and a wind force of our own added. RSMPS itself stays MIT licensed; these files are Apache-2.0. Parts of NeDO's contact code are adapted from the Newton physics library (Copyright (c) 2025-2026 The Newton Developers, Apache-2.0, <https://github.com/newton-physics/newton>); that part is not in RSMPS yet. The trained weights (`2026-12-05.pt`, 462,235 bytes, SHA-256 `2be06733c735120e89ad008b1a79e216290a3026db9b83d5cb6389e06b3c498f`) are not part of RSMPS and are downloaded only on request (see Optional AI models below); a copy is kept in `test-assets/nedo/` for the tests. NeDO's authors state that it was trained on garments from HOOD and ContourCraft, motions from VTO-Dataset and SMPL bodies; the weights hold none of that data. The Apache License 2.0, as NeDO ships it:

```
                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright [yyyy] [name of copyright owner]

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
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
| Depth Anything 3 Mono Large, 4-bit (`da-v3-mono-large_q4f16_opset21_optimized.onnx`; ONNX export by Jens Duttke, pinned revision `17ee0593a09b26b69e0922f1e794fa32b025349e`) | Apache-2.0 | <https://huggingface.co/Jens-Duttke/Depth-Anything-3-MONO-ONNX> |
| AdaIN style transfer, encoder and decoder (`adain-vgg.onnx`, `adain-decoder.onnx`; weights of naoto0804/pytorch-AdaIN, ONNX export by axinc-ai/ailia-models, pinned revision `ca79d77e034b14bb99a4b2a6e3670c70cbcfb679`) | MIT | <https://huggingface.co/Bildaro/lintabsort-aidan> |
| SlimSAM-77-uniform, picture reader and mask maker (`onnx/vision_encoder_fp16.onnx`, `onnx/prompt_encoder_mask_decoder_fp16.onnx`; ONNX export by Xenova, pinned revision `5850ab45f587c112167512ffef949107115e26a0`) | Apache-2.0 | <https://huggingface.co/Xenova/slimsam-77-uniform> |
| DINOv2 small (`onnx/model_fp16.onnx`; ONNX export by onnx-community of `facebook/dinov2-small`, pinned revision `8b1f705a3a7f6f062f6bdd21986c1583d3ef105d`) | Apache-2.0 | <https://huggingface.co/onnx-community/dinov2-small> |
| Neural cloth solver weights (`checkpoints/2026-12-05.pt` of NeDO, pinned commit `7fdfb8c074c44d8257089f992e37cb431ed58933`, 462,235 bytes) | Apache-2.0 | <https://raw.githubusercontent.com/zhojyu/nedo/7fdfb8c074c44d8257089f992e37cb431ed58933/checkpoints/2026-12-05.pt> (project: <https://github.com/zhojyu/nedo>) |

Depth Anything V2 Small © the Depth Anything authors, Apache-2.0 (<https://huggingface.co/depth-anything/Depth-Anything-V2-Small>). The model file is not part of RSMPS, is never bundled and is never downloaded unless you press Download in Plugins > AI models. It runs on your own computer and nothing is uploaded. The larger Depth Anything V2 models (Base, Large, Giant) are licensed CC-BY-NC and are deliberately not offered.

Depth Anything 3 Mono Large © ByteDance Seed, Apache-2.0 (<https://huggingface.co/depth-anything/DA3MONO-LARGE>), in the ONNX export by Jens Duttke. Like the small model it is not part of RSMPS and is only downloaded when you press Download. Depth Anything 3 Large, Giant and Nested are CC-BY-NC and are not offered.

AdaIN style transfer (Xun Huang and Serge Belongie, "Arbitrary Style Transfer in Real-time with Adaptive Instance Normalization", 2017): weights © 2018 Naoto Inoue, MIT (<https://github.com/naoto0804/pytorch-AdaIN>). The encoder is the first layers of VGG-19 © Visual Geometry Group, University of Oxford, whose original weights were published under CC BY 4.0. Used by the AI Style Transfer node; the two files are not part of RSMPS, are never bundled and are never downloaded unless you press Download (in the node's panel or in Plugins > AI models).

SlimSAM-77 © the SlimSAM authors (based on Segment Anything by Meta AI), Apache-2.0; ONNX export by Xenova (<https://github.com/czg1225/SlimSAM>). Used by the AI Mask node; the two files are not part of RSMPS, are never bundled and are never downloaded unless you press Download (in the node's panel or in Plugins > AI models). They run on your own computer and nothing is uploaded.

DINOv2 small © Meta Platforms, Inc., Apache-2.0 (<https://huggingface.co/facebook/dinov2-small>), in the ONNX export by onnx-community. Used by the Match Cut node's Custom region pattern; the file is not part of RSMPS, is never bundled and is never downloaded unless you press Download (in the node's panel or in Plugins > AI models). It runs on your own computer and nothing is uploaded.

Neural cloth solver weights © Jingyu Zhou, Chenyang Zhou, Junjie Cao, Miles Macklin, Anka He Chen (the NeDO authors), Apache-2.0 (<https://github.com/zhojyu/nedo>). The file is not part of RSMPS, is never bundled and is never downloaded unless you press Download Neural solver (in the Flag, Cape or Cloth panel or in Plugins > AI models). It is fetched from raw.githubusercontent.com, checked against its SHA-256, read by RSMPS itself (the file is never executed) and runs on your own computer; nothing is uploaded.

## Optional add-on programs for Splat from Video and Track Camera (desktop app)

| Program | Version | License | Project |
| --- | --- | --- | --- |
| COLMAP (Windows no-CUDA, Windows CUDA, macOS arm64 builds) | 4.2.1 | BSD-3-Clause; the release archives also contain third-party libraries under their own licences (Qt LGPL-3.0, Boost, Ceres, OpenImageIO, ONNX Runtime; NVIDIA CUDA runtime in the CUDA build) | <https://colmap.github.io/license.html> |
| Brush | 0.3.0 | Apache-2.0 | <https://github.com/ArthurBrussee/brush> |

Neither program is part of RSMPS or bundled with it. They are downloaded from their GitHub releases only when the user presses Install in Plugins > Official add-ons (pinned URL, size and SHA-256; the licence is shown first), or the user locates a copy they already have. They run as **separate executables** started with argument arrays (`child_process.spawn`, no shell); nothing is linked into RSMPS's MIT code. Track Camera uses COLMAP only (no Brush). Not used, for licence reasons: the INRIA 3DGS reference code (non-commercial), OpenSplat (AGPL), gsplat (needs Python / PyTorch), VGGT / MASt3R (gated or non-commercial weights).

## Optional add-on program for video export (desktop app)

On Windows the FFmpeg add-on can download Gyan Doshi's FFmpeg "essentials" build 9.0.2 (<https://github.com/GyanD/codexffmpeg>), GPL-3.0-or-later (it includes GPL libraries such as x264 and x265). It is downloaded only when the user asks, checked against a pinned SHA-256, and never bundled. RSMPS runs it as a separate executable for the FFmpeg export formats, HAP conversion and Go live streaming. On macOS it can download Martin Riedl's static FFmpeg 9.1 build (<https://ffmpeg.martin-riedl.de>, build script <https://git.martin-riedl.de/ffmpeg/build-script>), for Apple silicon and Intel, GPL-3.0-or-later, under the same rules. On Linux the user installs or locates their own FFmpeg.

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
