# Credits & references

RSMPS is an original MIT-licensed implementation. It was inspired by, and references algorithms and data from, the following projects and papers. No source code from the projects below is copied into this repository; where an implementation is derived from an algorithm, the algorithm is cited here and in the source header.

## Core inspiration

### pixel-mosaic — Yogthos

- Repository: <https://github.com/yogthos/pixel-mosaic>
- License: MIT
- Used for: the idea of edge-aware pixelation that aligns sampling windows with image edges, Sobel + non-maximum suppression edge maps, percentile thresholding, and edge-aware colour blending. RSMPS's sampler, canonical working resolution, offset-field smoothing and layer pipeline are independently implemented and extended.

### Ditherista / libdither — Robert Kist

- Ditherista: <https://github.com/robertkist/ditherista> (MIT)
- libdither: <https://github.com/robertkist/libdither> (BSD-style; includes kdtree and uthash notices)
- Used for: the breadth and naming of the dither/quantization method catalog, palette import/export workflows and UI inspiration. All dithering code in RSMPS is original TypeScript. The catalog includes standard algorithms from the papers listed below.

### obamify — Spu7Nix

- Repository: <https://github.com/Spu7Nix/obamify>
- License: MIT
- Used for: the idea behind the Rearrange Pixels node: give every pixel of one picture a new spot so that together they form another picture (a colour + distance assignment improved by swaps), animate them flying there, and draw each screen pixel from its nearest moving pixel (Voronoi cells via jump flooding) so no gaps open. RSMPS's assignment, motion and GPU drawing are written independently in TypeScript/WGSL; no code is copied.

### Mediabunny — Vanilagy

- Site: <https://mediabunny.dev>
- Repository: <https://github.com/Vanilagy/mediabunny>
- License: MPL-2.0
- Used as an unmodified dependency for MP4/WebM demuxing, WebCodecs video decoding and muxing/encoding. See `THIRD_PARTY_NOTICES.md`.

### hls.js — video-dev

- Repository: <https://github.com/video-dev/hls.js>
- License: Apache-2.0
- Used as an unmodified dependency, loaded only when needed, to play live .m3u8 streams in the URL / Stream node. See `THIRD_PARTY_NOTICES.md`.

## Colour science

- **OKLab** — Björn Ottosson, “A perceptual color space for image processing”, MIT. <https://bottosson.github.io/posts/oklab/>
- **WCAG 2.1 contrast ratio** — W3C. <https://www.w3.org/TR/WCAG21/#contrast-minimum>
- **Machado et al. (2009)** colour-vision-deficiency simulation matrices.
- **HSL / sRGB / linear RGB** conversions follow the standard IEC 61966-2-1 definitions.
- **Colour spaces**: ITU-R BT.709 (Rec.709 luma and primaries), ITU-R BT.2020, and SMPTE EG 432-1 (Display P3). The conversion matrices are derived from the published chromaticities.
- **Chromatic adaptation**: Bradford (Lam 1985) and CAT16 (Li et al. 2017).
- **Illuminant colour**: Planckian locus approximation (Kim et al. 2002) and the CIE daylight locus.
- **Camera log curves**: implemented from the vendors' published documents: Cineon (Kodak), S-Log3 (Sony technical summary), ARRI LogC3 (ARRI white paper), V-Log (Panasonic V-Log/V-Gamut reference), ACEScct (Academy S-2016-001), DaVinci Intermediate (Blackmagic Design white paper) and Samsung Log (Samsung Log White Paper, 2025). Only the published formulas are used; no vendor code or LUT files are included.
- **Tone curves**: John Hable's filmic tone curve (GDC 2010), used by Exposure, and extended Reinhard tone mapping.

## Image processing

- **Kuwahara et al. (1976)** — “Processing of RI-angiocardiographic images”; edge-preserving Kuwahara filter.
- **Haeberli (1990)** — “Paint by Numbers: Abstract Image Representations”; histogram oil-paint filter.
- **Perlin (1985)** and **Musgrave** — fractal value noise used for displacement and texture.
- **Sobel** edge operator; **Canny-style non-maximum suppression** and percentile thresholding.
- **Gortler et al. (1996)** — push–pull pyramid reconstruction, the basis for the inpainting initialization.
- **Telea (2004)** and **Bertalmio et al. (2000)** — directional and diffusion inpainting inspiration.
- **Scale2x / Scale3x**: Andrea Mazzoleni's published pixel-art rules (AdvMAME), after Eric Johnston's EPX; used by the upscale node. The implementation is original, from the published rules.
- **Zhang and Suen** thinning and **Ramer–Douglas–Peucker** line simplification: used to turn edges into drawable lines (`src/engine/lib/outline-path.ts`).
- **Otsu (1979)** thresholding: used when reading printed scan strips (`src/io/print/scan/strip.ts`).
- **Miangoleh et al. (CVPR 2021)**: "Boosting Monocular Depth Estimation Models to High-Resolution via Content-Adaptive Multi-Resolution Merging". The idea behind AI Depth's tiled detail pass, in a much simpler form (a fixed grid and a linear blend).
- **Chen and Schmidt (2016)**: "Fast Patch-based Style Transfer of Arbitrary Style"; the style swap in the AI Style Transfer node.

## Simulation

- **Small Steps in Physics Simulation** — Miles Macklin, Kier Storey, Michelle Lu, Pierre Terdiman, Nuttapong Chentanez, Stefan Jeschke, Matthias Müller (SCA 2019), and **XPBD: Position-Based Simulation of Compliant Constrained Dynamics** — Macklin, Müller, Chentanez (2016). The method behind the cloth nodes (Flag, Cape and Cloth drape; code in `src/engine/lib/cloth/`); the code is an original TypeScript implementation.
- **Neural Deformable Optimizer (NeDO)** — Jingyu Zhou, Chenyang Zhou, Junjie Cao, Miles Macklin, Anka He Chen (2026). The Neural cloth solver (the Solver setting of Flag, Cape and Cloth; code in `src/engine/lib/cloth/neural/`) is a TypeScript and WebGPU port of their method, Apache-2.0; the trained weights are the authors', Apache-2.0, an optional download. <https://github.com/zhojyu/nedo>
- **Position Based Fluids** — Miles Macklin and Matthias Müller (SIGGRAPH 2013). The method behind the Liquid 3D node (`src/engine/lib/liquid/sim.ts`); the code is an original implementation.
- **Rapier** physics engine — Dimforge, Apache-2.0, <https://rapier.rs>. It powers the Physics, ragdoll and floating-object features, used unmodified as the npm package `@dimforge/rapier3d-deterministic-compat`.

- **Manifold**: Emmett Lalish and contributors, Apache-2.0, <https://github.com/elalish/manifold>. The cut, join and common steps of a 3D Modeler recipe, used unmodified as the npm package `manifold-3d` (WebAssembly), loaded only when a recipe uses one of them.

## 3D from video and camera tracking

- **COLMAP**: Johannes L. Schönberger and contributors, ETH Zurich and UNC Chapel Hill, BSD-3-Clause. <https://colmap.github.io>, <https://github.com/colmap/colmap>. An optional desktop add-on that finds the camera of every frame. Splat from Video and Track Camera (`desktop/addons/camera-track.mjs`) both use it. It is never bundled: it is downloaded from its official GitHub release only when you press Install, and checked against a pinned SHA-256 (`desktop/addons/catalogue.json`). The release archives contain third-party libraries under their own licences; the CUDA build includes NVIDIA CUDA runtime libraries. See `THIRD_PARTY_NOTICES.md`. Papers: Schönberger and Frahm, "Structure-from-Motion Revisited" (CVPR 2016); Schönberger, Zheng, Pollefeys and Frahm, "Pixelwise View Selection for Unstructured Multi-View Stereo" (ECCV 2016).
- **Brush**: Arthur Brussee, Apache-2.0, <https://github.com/ArthurBrussee/brush>. An optional desktop add-on that trains the Gaussian splats for Splat from Video. Not bundled.
- **Umeyama (1991)**: "Least-squares estimation of transformation parameters between two point patterns"; the similarity alignment used to compare solved cameras with known ones (`src/engine/lib/colmap.ts`).

## Procedural nature

- **ez-tree** 1.1.0 — Daniel Greenheck, MIT License, <https://github.com/dgreenheck/ez-tree>. The Tree node's branch-growing algorithm is ported to TypeScript from ez-tree. The MIT notice is kept in `src/engine/lib/environment/tree-gen.ts`. The bark and leaf textures of ez-tree are not used.

## Dithering

- **Bayer (1973)** — ordered dithering matrices.
- **Floyd & Steinberg (1976)** — error diffusion.
- **Jarvis, Judice & Ninke (1976)** — three-row error diffusion.
- **Stucki (1981)** — error diffusion.
- **Burkes (1988)** — two-row error diffusion.
- **Sierra (1989)** — Sierra, Two-row Sierra and Sierra Lite kernels.
- **Stevenson & Arce (1985)**: hexagonal-grid error diffusion kernel.
- **Bill Atkinson / Apple** — Atkinson dithering.
- **Shiau & Fan (1997)** — Shiau–Fan kernel.
- **Ulichney (1993)** — “The void-and-cluster method for dither array generation”; the 64×64 blue-noise matrix is generated by `scripts/generate-blue-noise.mjs`.
- **Riemersma (1998)** — “An optimum dispersed-dot dither matrix”; Hilbert-curve error diffusion.
- **Joel Yliluoma (2009)** — “Arbitrary-palette positional dithering”; the palette-blend mode is a simplified original implementation inspired by the article. <https://bisqwit.iki.fi/story/howto/dither/jy/>

## Audio, motion and video

- **Ellis (2007)**: "Beat Tracking by Dynamic Programming"; the beat tracker (`src/engine/lib/beat.ts`).
- **Karplus and Strong (1983)**: plucked-string synthesis; the Plucked String node.
- **One Euro filter**: Casiez, Roussel and Vogel (CHI 2012); smooths motion in Body Pose and in recorded motion (`src/engine/lib/motion-math.ts`).
- **J.M.P. van Waveren**, "Real-Time DXT Compression" (2006), and the YCoCg-DXT5 method (van Waveren and Castaño, 2007; the one cited by the HAP specification): the block compressors behind HAP export (`src/io/encoders/dxt.ts`). The S3TC patents have expired.

## File formats written from public specifications

RSMPS writes these files with its own code, written from the public specifications. No code from the reference libraries is copied.

- **HAP**: Vidvox, specification under BSD-2-Clause (`src/io/encoders/hap.ts`). HAP is a name used by its owner; this project is not affiliated with Vidvox.
- **FLAC**: Xiph.Org; royalty-free, specification published under CC BY.
- **Snappy**: Google's published format description (used inside HAP).
- **QOI**: qoiformat.org; MIT-licensed reference, free to implement.
- **TIFF**: Adobe's open specification (1992). TIFF is a trademark of its owner.
- **APNG**: the Animated PNG specification (an extension of PNG, an open W3C / ISO standard).
- **AIFF**: Apple's Audio Interchange File Format 1.3 specification.
- **OpenEXR**: the Academy Software Foundation's openly documented file layout (the library itself is BSD-3-Clause and is not used).
- **Radiance HDR**: Greg Ward's format, published with the Radiance source.
- **GIF89a**, **TGA**, **BMP**, **PPM / PAM** and **ICO**: public format specifications. The LZW patents behind GIF have expired.

## Palettes

- **PICO-8** — Lexaloffle Games. <https://www.lexaloffle.com/pico-8.php>
- **Sweetie 16** — GrafxKid. <https://lospec.com/palette-list/sweetie-16>
- **Endesga 32** — Endesga. <https://lospec.com/palette-list/endesga-32>
- **DawnBringer 16** — DawnBringer. <https://lospec.com/palette-list/dawnbringer-16>
- **Game Boy DMG** — Nintendo hardware palette; Game Boy is a trademark of Nintendo. This project is not affiliated with or endorsed by Nintendo.
- **CGA 16** — IBM CGA hardware palette.
- **Grayscale 16**, **1-bit Ink** — original palettes generated for this project.
- Palette file formats: GIMP `.gpl`, JASC-PAL, Paint.NET / Lospec `.hex` / `.txt`, and JSON. Format documentation is available on Lospec and in the GIMP/Paint.NET documentation.

## Live web pages

- [naga](https://github.com/gfx-rs/wgpu), the shader translator of the wgpu project (MIT OR Apache-2.0): turns the app's WGSL shaders into GLSL ES 3.00 while a live page is exported (`rust/shaders`).

## UI & tooling

- **Adobe Color** — inspiration for the colour wheel, harmony rules and contrast panel. RSMPS is not affiliated with Adobe.
- **React**, **React DOM**, **Vite**, **TypeScript**, **Vitest**, **tsx**, **esbuild**, **fflate**, **sharp**, **ffmpeg** — see `THIRD_PARTY_NOTICES.md`.
- **ONNX Runtime Web** (MIT) and **Depth Anything V2 Small** (Apache-2.0, © the Depth Anything authors; an optional download, never bundled) — they power the AI Depth node. See `THIRD_PARTY_NOTICES.md`.
- **YuNet face detector** (MIT, © 2020 Shiqi Yu, from the OpenCV Zoo; a 230 KB file that ships with the app) — it powers the Detect Faces node, on the same ONNX Runtime Web. See `THIRD_PARTY_NOTICES.md`.
- **Pose landmarker and MediaPipe Tasks Vision** (Apache-2.0, © Google LLC; a 9.4 MB model file and the package's WebAssembly, both shipped with the app and loaded only when used) — they power the Body Pose node, which finds a person's body in a video or live camera. See `THIRD_PARTY_NOTICES.md`.
- **Selfie segmenter** (Apache-2.0, © Google LLC; a 250 KB model file shipped with the app and loaded only when used, run by the same MediaPipe Tasks Vision package) — it powers the Person Mask node, which cuts people out of a video or live camera. See `THIRD_PARTY_NOTICES.md`.
- **Face landmarker** (Apache-2.0, © Google LLC; a 3.8 MB model file, SHA-256 `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`, shipped with the app and loaded only when used, run with the same MediaPipe Tasks Vision package as above) — it powers the Face Capture node, which follows a face in a video or live camera. See `THIRD_PARTY_NOTICES.md`.
- **EfficientDet-Lite0 object detector** (Apache-2.0, © Google LLC; a 4.6 MB model file shipped with the app and loaded only when used, run by the same MediaPipe Tasks Vision package) — it finds the box around a cat, dog or other four-legged animal for the Animal Pose node. See `THIRD_PARTY_NOTICES.md`.
- **RF-DETR-Seg Nano** (Apache-2.0, © Roboflow, Inc.; <https://github.com/roboflow/rf-detr>; a 70 MB ONNX export of the model, shipped with the app, loaded only when used, run with onnxruntime-web; trained on COCO) — it finds everyday things and draws their real outlines for the Find Objects node. Model card and the release copy: <https://github.com/GustafMos/rsmps/releases/tag/models-rf-detr-seg-nano-1>.
- **Animal pose model** (trained by the RSMPS project on the **AP-10K** dataset, © the AP-10K authors, CC BY 4.0, <https://github.com/AlexTheBad/AP-10K>, from **DINOv2** ViT-S/14, © Meta Platforms, Inc. and affiliates, Apache-2.0) — it finds the 17 body points of the animal in the Animal Pose node. We changed the data into a trained model; no dataset images are included. See `THIRD_PARTY_NOTICES.md`.
- **AdaIN style transfer** (MIT, weights © Naoto Inoue, method by Xun Huang and Serge Belongie; encoder from VGG-19 © Visual Geometry Group, University of Oxford; an optional download, never bundled) — it powers the AI Style Transfer node, on the same ONNX Runtime Web.
- **SlimSAM-77** (Apache-2.0, © the SlimSAM authors, based on Segment Anything by Meta AI; ONNX export by Xenova; an optional download, never bundled) — it powers the AI Mask node, on the same ONNX Runtime Web.
- **Universal Animation Library** (Standard) by **Quaternius** (CC0 1.0, public domain; <https://opengameart.org/content/universal-animation-library>) — the ready-made human moves (walk, jog, sprint, jump, crouch, sit, punch, dance and more) of the Animation and Walk and Run nodes. The animations were converted into body-point data (`public/animations/`, made by `scripts/animations/convert.ts`); the original file is not part of this repository. See `THIRD_PARTY_NOTICES.md`.
- All icons are original inline SVG drawn for this project.
- **Pixeloid Sans** (`public/fonts/PixeloidSans-Bold.ttf`) — Copyright © 2020-2023 GGBotNet (<https://ggbot.net/fonts/>), Reserved Font Name "Pixeloid", SIL Open Font License 1.1. The full license is in `public/fonts/Pixeloid-License.txt`. The interface (`src/ui/tokens.css`) and the game player use it. No other fonts are bundled; no web fonts are loaded.
- **Model Context Protocol TypeScript SDK** (MIT, © 2024 Anthropic, PBC) and **Zod** (MIT, © 2025 Colin McDonnell) power the MCP server (`src/mcp`, `docs/MCP.md`) that lets AI assistants build graphs.
- **Electron** (MIT, © Electron contributors / GitHub Inc.) and **electron-updater** (MIT) make the desktop app and its self-update. Electron ships Chromium's own license file with the app.
- **ws** (MIT) and **selfsigned** (MIT) run the desktop phone link. **jsQR** (Apache-2.0) is used in tests only.
- **Android Browser Helper** 2.8.0 (Apache-2.0, Google) is used by the Android app, a thin wrapper made with Google's **Bubblewrap**. See `android/README.md` and `docs/ANDROID.md`.
- **Wrangler** (MIT OR Apache-2.0, a development tool only) deploys the Crowd Cameras relay in `crowd-relay/`. The relay is a small Cloudflare Worker that each user puts on their own Cloudflare account; RSMPS runs no shared server.
- Test images and videos are procedurally generated by `scripts/make-test-images.mjs` and ffmpeg’s `testsrc2` filter. No third-party photography is included.

## Asset licenses

The MIT license in `LICENSE` covers the source code in this repository. Palette values are factual colour data; the palette names and authors are credited above. Trademarks remain the property of their owners.

## Built-in skies (HDRIs)

- **Poly Haven** — <https://polyhaven.com>, CC0 (public domain). The Sky node's built-in skies (Venice sunset, Quarry, Spruit sunrise, Blouberg sunrise, Moonless golf, Pedestrian overpass) are Poly Haven HDRIs, bundled in `public/skies/`. Thanks to Poly Haven and its photographers.
