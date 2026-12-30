# RipScorpy Media Processing Suite (RSMPS)

<p align="center">
  <a href="https://gustafmos.github.io/rsmps/"><img alt="Open RSMPS in your browser" src="https://img.shields.io/badge/Open%20RSMPS%20in%20your%20browser-no%20install%20needed-4cc9f0?style=for-the-badge" height="44"></a>
  &nbsp;
  <a href="https://gustafmos.github.io/rsmps/beta/"><img alt="Open the RSMPS beta in your browser" src="https://img.shields.io/badge/Open%20the%20beta%20in%20your%20browser-newest%20features-f72585?style=for-the-badge" height="44"></a>
</p>

[![CI](https://github.com/GustafMos/rsmps/actions/workflows/ci.yml/badge.svg)](https://github.com/GustafMos/rsmps/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-4cc9f0.svg)](LICENSE)

**A GPU node graph for live visuals at concerts, streams and VJ sets, and for everything else you make with pictures and sound: video editing and VFX, motion graphics, 3D, pixel art and game assets, and audio.**

Live work is one part of RSMPS, not the whole of it: the same nodes render finished files, so one tool covers the show, the edit and the assets.

![RSMPS: a pixel-art pipeline (Media In, Pixelate, Dither with a Palette, CRT Display, Output) with the result in the viewer and the CRT node's settings in the inspector](docs/screenshots/01-hero.png)

RSMPS started as PixelArtify Studio, a pixel-art converter made for the game *Filmmaker Survivor*. It is now a general media
processing suite built like Blender's shader nodes or DaVinci Fusion: small nodes that receive data on their inputs and pass
results along their wires.

> MIT licensed · local-first · no account · no upload · your media stays on your machine.

> **Beta.** RSMPS is in early development. Many features are new and not fully tested. If something looks wrong or breaks, please [report it](https://github.com/GustafMos/rsmps/issues/new): every report helps.

**Help:** [Wiki](https://github.com/GustafMos/rsmps/wiki) (short guides and a page for every node) · **Web app:** [stable](https://gustafmos.github.io/rsmps/) or [beta](https://gustafmos.github.io/rsmps/beta/) · **Desktop app:** [itch.io](https://ripscorpy.itch.io/rsmps) or [Gumroad](https://ripscorpy.gumroad.com/l/rsmps) (pay what you want) · **Versions:** [Releases](https://github.com/GustafMos/rsmps/releases) (source) · **Changelog:** [CHANGELOG.md](CHANGELOG.md)

**Stable or beta?** Stable is the last release that was fully tested. Beta is where every new feature lands first, so it has the newest tools for live shows, but things in it can still break.

---

## What it looks like

One picture (a 3D render of old CRT televisions showing sea footage, by the author), eight looks. Every tile is a small graph of one to three nodes, rendered through the same engine the app
uses (the graphs are in [scripts/screenshots/graphs](scripts/screenshots/graphs)).

![The original render of four CRT televisions next to eight looks: pixel art with dither, CRT display, analog video, scan line relief, echo trail, lens blur, halftone and 3D objects](docs/screenshots/looks.png)

The pixel-art and CRT look in motion (a looping render of the same picture scrolling through Pixelate, Dither and CRT Display):

![A looping animation of the CRT televisions scene scrolling under the pixel-art and CRT look](docs/screenshots/anim-crt.webp)

### Made with RSMPS: mixed-media examples

Two animations made with the Print and scan workflow (see below): the frames were printed on paper, drawn on and collaged
by hand, photographed, and recovered by RSMPS as an animation.

| | |
| --- | --- |
| ![A looping scan of two cats on a shelf next to a radiator, in grainy black and white paper texture](docs/screenshots/scan-example-1.webp) | ![A looping scan of a rubber ring tumbling over a motorway at night, with hand-drawn red and blue words, a torn green paper strip and a one-cent coin added on the paper](docs/screenshots/scan-example-2.webp) |
| Cats on a shelf, printed and scanned back | Ink, paper and a coin on top of a printed animation |

Footage and scans by the author.

---

## What it does

- **Real node graph.** Every node is a pure function of its inputs and settings. An effect placed after another effect
  processes that effect's result; there is no hidden fixed pipeline.
- **Batch by design.** Put many files in a Media In node and the graph runs once per file. Lengths are authored in unit
  pixels and scaled to each file, so a 480p and a 4K source get the same look.
- **GPU everywhere.** One WebGPU device; images stay on the GPU from decode to display. Results are cached per node and only
  nodes that read the clock re-render per frame.
- **One-click looping.** Turn on Loop and every built-in animator repeats exactly over the project duration. `Make Loop`
  cross-fades any footage into a seamless loop.
- **Compare, queue, share, start fast.** Snapshots of the viewer with A/B compare (wipe at any angle, side by side, toggle, onion, difference) and one-click
  "what did this node change"; a render queue that renders several projects one after another; sharing a look as a small file or a link (without your media);
  a start screen with templates; stop-motion capture from a camera with onion skin. See [docs/RECIPES.md](docs/RECIPES.md).
- **Groups and repeat groups.** Select nodes and press Ctrl+G: they become one node with exposed settings; a repeat group applies its nodes N times (see Infinite Zoom below).
- **Live and reactive.** Beat Detector and "React to sound" on any number setting, MIDI learn on any setting, and an interface-free Output window for a projector.
- **Color grading and new looks.** White Balance, Lift Gamma Gain, Curves (including Hue vs Sat), Exposure, LUT, HSL Qualifier and a Scope; Subtitles, Digital Glitch, Analog Video, Infinite Zoom, Array, Kaleidoscope, Feedback, Material 2D and Normal Map.
- **3D and splats.** SDF 3D, Image to 3D, 3D Array, Materials, Gaussian Splat files, Picture to Splats, AI Depth (optional model, never downloaded by itself) and Splat from Video (desktop app, optional add-ons).
- **More than 380 nodes** in 22 families, each one file under `src/engine/nodes/`: Input, Output, Generate, Color, Filter,
  Stylize, Pixel Art, Transform, Composite, Mask, Detect & Track, Time, Math & Utility, Audio Source, SDF Modelling,
  Audio Effects, Synth & MIDI, Terrain, Curves & Paths, Fire, Smoke & Water, Game, Environment.

![The add-node menu open over a small graph, listing the node categories and the Pixel Art nodes](docs/screenshots/05-add-menu.png)

### Pixel art, palettes and dithering

Edge-aware pixelation, palettes (built-in, custom, extracted from an image), 27 dither algorithms, palette swap and crisp
upscale. **Palette Studio** (the *Palettes* button) builds palettes from color harmonies, ramps or an image, checks
accessibility, and sends the result to a Palette node.

![Palette Studio open on the From image tab, with six colors extracted from the test scene and shown on a harmony wheel](docs/screenshots/06-palette.png)

### CRT, analog video and other looks

CRT Display models the tube (scan lines locked to the art pixels, phosphor mask, glow, curvature), Analog Video the tape and
RF chain. There are also scan lines, scan line relief, halftone, grain, bloom, lens blur, echo and feedback trails, pixel
sorting, kuwahara and watercolor styles, outlines and more. Number, color and palette parameters can be driven by a wire.

### Groups and Infinite Zoom

Select nodes and press Ctrl+G to bundle them into one node that shows only the settings you expose. Infinite Zoom makes a picture contain a smaller copy of
itself, forever, while the camera falls in; with Loop on it repeats exactly. Below, a letter with a hole is bundled with its Infinite Zoom in a group whose letter and copy scale are exposed on the group node.

![A group named Logo fall with its Letter and Copy scale settings exposed, feeding a Merge, a Bloom and an Output node; the viewer shows a yellow letter O with smaller copies of itself falling into its hole](docs/screenshots/08-logo-fall.png)

### Captions and subtitles

The Subtitles node turns an .srt or .vtt file (or lines you type, with optional times) into styled captions: words pop in time, highlight the spoken word, and fit any frame, such as a vertical 1080 by 1920 video.

![A vertical 1080 by 1920 frame with a gradient background and the caption "Words pop in" in white bold letters with a yellow highlighted word, and the Subtitles node's settings in the inspector](docs/screenshots/09-subtitles.png)

### Materials on flat pictures

Material 2D turns the transparency of a flat picture into a bevelled object lit by any Material node: chrome, gold, plastic, clay, glass, toon, hologram or wire contours.

![The text RSMPS turned into a bevelled gold logo by a Material 2D node fed with a metal Material node, merged over a radial gradient, with the Material 2D settings in the inspector](docs/screenshots/10-material-2d.png)

### 3D generators, cameras and animation

Primitive 3D objects with their own 3D Camera nodes (perspective, orthographic, isometric, dimetric, fisheye, 360 degree
panoramic and cylindrical), plus gradients, noise, patterns, shapes, particles and text. LFO and Keyframes nodes drive any
number parameter; the curve editor edits keyframes, splines and bezier handles.

![Two 3D objects with different cameras merged over a gradient, an LFO node spinning one and a Keyframes node tilting the other, with the curve editor open](docs/screenshots/02-generate.png)

### Characters, motion capture and animals

Add a **3D Character** and a grey mannequin shows up at once; use your own .glb or .vrm file if you like. **Body Pose** and **Face Capture** follow a person in a webcam or video, and the character moves like them. The **Animation** and **Locomotion** nodes give ready-made human moves from a free CC0 library. **Animal Pose** finds cats, dogs and other four-legged animals and draws their skeleton. See [docs/MOCAP.md](docs/MOCAP.md) and [docs/CHARACTERS.md](docs/CHARACTERS.md).

### Physics, ragdolls and cloth

The **Physics** node lets objects fall, bump and stack (powered by Rapier). A **Ragdoll** lets a character go limp and fall at a moment you choose. **Flag**, **Cape** and **Cloth drape** are cloth that moves the same way every time you play or export. See [docs/CLOTH.md](docs/CLOTH.md).

### Nature and worlds

The Terrain family makes landscapes. The Environment family adds Tree, Rock, Clouds, Grass, Flowers, Rivers, Cliffs and Terrain Colors, and **Scatter on Terrain** spreads them over the ground. The **Sky** node comes with built-in skies (CC0, from Poly Haven).

### Fire, smoke, fog and water

**Smoke & Fire 3D** and **Explosion 3D** draw real-time fire, smoke, steam and blasts. **Fog** fills a scene with mist. **Liquid 3D** pours water on the graphics card, and objects can float or sink in it. See [docs/FIRE_SMOKE.md](docs/FIRE_SMOKE.md).

### Curves and paths

Draw a path, then send things along it: **Follow Path** moves an object, **Path Camera** flies a camera, and you can make a tube, copies or text along a path. A path can also be turned into a polygon mask.

### Games

The Game family has nodes for making a small game inside the graph, and the start screen has game templates such as Walk the hills, Burrow and Swarm Night. Press Play to try it, and export it as a playable web game (a .zip you can put on itch.io or any web server). See [docs/GAME_ASSETS.md](docs/GAME_ASSETS.md) for sprites and tiles.

### Live shows and streaming

**Go live** streams your picture to several places at once (Twitch, YouTube, TikTok and other addresses), with a vertical picture option and your microphone. **Live mode** keeps time running so animations carry on. **Camera In**, **Stream In** and **Phone Camera** bring live pictures in. **Crowd Cameras** turns audience phones into live cameras through a QR code; it needs a small free relay that you put online once on your own Cloudflare account (see [crowd-relay/README.md](crowd-relay/README.md) and [docs/LIVE_INPUT.md](docs/LIVE_INPUT.md)).

### AI assistants (MCP)

Tell an AI assistant what look you want and it builds the graph for you and hands back a link. See [docs/MCP.md](docs/MCP.md).

### Audio and MIDI in the same graph

Microphone, audio files, a MIDI keyboard, MIDI devices, pitch-to-MIDI, synths, drums, a sampler, compressor, EQ, delay, reverb
and more, mixed by wiring and arranged on an Audio Timeline node with audio and MIDI tracks (record into it, loop it, quantize).
Sound can drive pictures: *Sound to Numbers* turns loudness, bass/mid/treble and pitch into numbers for any parameter, and
MIDI notes and values do the same.

![A synth chain with an Audio Timeline node and its timeline panel open, plus Sound to Numbers driving the rotation of a 3D object](docs/screenshots/03-audio.png)

### Masks, cut-outs and parallax

Color and luma keys, subject mask, paint mask, inpainting that fills a cut-out from its edges, layer splitting and a looping
parallax camera.

### Detect and track

Blob, color and motion detectors, a tracker, and *Regions to Mask* so any effect can be limited to tracked areas; HUD
overlays, trails, follow-crop and sprite stamping.

![Blob Tracker feeding Track, whose regions drive a mask for a halftone effect and a bracket overlay](docs/screenshots/04-track.png)

### Print and scan back

Export animation frames as printable sheets with registration marks, draw on them, photograph them, and get the frames back
aligned as an image sequence. The two mixed-media examples near the top of this page were made this way. The Scan tab finds the markers, corrects tilt and perspective, cuts the frames and hands them to
a clean-up graph. The picture below is a sheet the app printed itself, "photographed" synthetically (tilted, on a
table-colored background) and read back; see [docs/PRINT_AND_SCAN.md](docs/PRINT_AND_SCAN.md).

![The Scan tab on its Clean up and export stage, with a clean-up graph (Scanned frames, Clean paper, Contrast, Upscale, Export) working on frames recovered from a photographed sheet](docs/screenshots/07-scan.png)

### On a phone or tablet

The same project opens on a phone with a layout of its own (View, Graph, Inspector, Media and More tabs, touch gestures, an add sheet instead of menus). The picture shows the desktop window and the phone layout side by side.

![The same pixel-art project on the desktop layout, with viewer, node graph and inspector, next to the phone layout showing the viewer, a transport bar and the tab bar](docs/screenshots/11-desktop-and-phone.png)

### Media: this project or all your files

The Media panel opens on **This project**: only the files this project uses or that you imported into it, sorted into bins.
**All files** is your whole library, so a clip imported two months ago for something else stays out of the way until you
want it; its **+** brings a file into this project. Right-click a file to add it to the graph, move it to a bin, or remove it
from this project (the file stays in your library).

![The desktop window with the Media panel on This project: one picture in the Unsorted bin with its right-click menu open (Add to graph, Rename, Move to bin, Remove from this project, Remove from library)](docs/screenshots/12-media-desktop.png)

| This project (phone) | All files (phone) |
| --- | --- |
| ![The phone layout's Media tab on This project, showing a picture and a video in the Unsorted bin](docs/screenshots/12a-media-phone-project.png) | ![The phone layout's Media tab on All files, where each file has a plus button to bring it into the project](docs/screenshots/12b-media-phone-all-files.png) |

### Plugins

A plugin is one JavaScript file exporting a node definition; it appears in the menus like a built-in
([docs/PLUGINS.md](docs/PLUGINS.md)).

---

## Quick start

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open <http://localhost:5173>. A browser with WebGPU is required (current Chrome or Edge, or another browser that ships WebGPU
on your system).

If a setting ever makes rendering hang, open `http://localhost:5173/?safe`: the project loads without rendering so you can
fix it, then remove `?safe`.

### Working in the graph

- **Shift+Space** or **Shift+A**: search and add a node. With a node selected, the new node is inserted into its chain.
- Drop a wire from one output onto another output to join them in a new node (Stack Layers with the held one on top, Mixer for sound, SDF Boolean for shapes); this also works onto a Stack, Mixer or Combine's output, so merges can be merged. Drop it on a node's body instead to add it to that node's list input (a new top layer, a Mixer input, an SDF Boolean shape). On touch, tap an output, then tap another output (join) or a node (add).
- Click a color to open the built-in picker; **Palettes** opens Palette Studio (harmony wheel, ramps, extract from image).
- **L** arranges the graph, **F** frames it, **B** bypasses the selected nodes.
- Shortcuts are listed under **?** and can be rebound; any node type can be given its own hotkey.

### Phone as a camera (optional)

`npm run dev:lan` adds the phone link: a phone can act as a live camera through a QR code (the Phone Camera node). On the
computer the app stays at `http://localhost:5173`, the same address as `npm run dev`, so both show the same projects; the phone
gets an https address of its own on the next port. The phone will warn that the connection is not private: choose Advanced,
then Proceed. It is your own computer. The other live inputs (Camera In, Stream In) are described in [docs/LIVE_INPUT.md](docs/LIVE_INPUT.md).

## Export formats

About seventy output formats, one entry each. The app writes most of them itself, in every version, with no add-on:

| | Written by the app itself | Written by the browser | Needs FFmpeg (desktop add-on or command line) |
| --- | --- | --- | --- |
| **Video** | HAP, HAP Alpha, HAP Q, Motion JPEG, PNG and uncompressed MOV | H.264, H.265, VP9, AV1 | ProRes-compatible, DXV-compatible, DNxHR-compatible, CineForm-compatible, lossless and delivery codecs |
| **Animated pictures** | GIF (exact for pixel art), Animated PNG | | Animated WebP, Animated AVIF |
| **Pictures and sequences** | QOI, TIFF (8 and 16 bit), TGA, BMP, ICO, PPM, OpenEXR, Radiance HDR | PNG, WebP, JPEG, AVIF where the browser can write it | DPX, JPEG 2000 |
| **Sound** | WAV (16, 24, 32-bit float), AIFF, FLAC | AAC, Opus | MP3, Opus OGG, Vorbis, ALAC |

Large video files are written to disk as they are made, so a 4K HAP export does not need the whole file in memory. See [docs/FORMATS.md](docs/FORMATS.md) for what each format is good for, sizes to expect and which route writes it, and [docs/CLI.md](docs/CLI.md) for `rsmps formats`.

## Desktop app

The desktop app is the same web app in an Electron shell: it runs offline and adds what a web page cannot do (the phone
link server, optional add-ons such as FFmpeg, backups on disk).

**Get the installer on [itch.io](https://ripscorpy.itch.io/rsmps) or [Gumroad](https://ripscorpy.gumroad.com/l/rsmps)** (pay what you want; free is fine). When a new
version is out on a Mac or a portable build, the app's **Get it** button opens that page.

The same installers for Windows, macOS and Linux are also attached to every [Release](https://github.com/GustafMos/rsmps/releases)
here (with `SHA256SUMS.txt`). You can also build the app yourself from any release:

```bash
npm ci
npm run desktop:build   # installer and portable build for the current OS, in release/
npm run desktop:smoke   # starts the built app once and checks that the UI and WebGPU come up
```

Builds made this way are **unsigned**, so Windows SmartScreen and macOS Gatekeeper show a one-time warning.

**Update check:** the desktop app asks GitHub once a day whether a newer version exists and sends nothing else (no account, no identifiers). The installed Windows app and the Linux AppImage then download the new version themselves and install it when you close RSMPS (or at once with "Restart now"); on a Mac, in the portable Windows zip and in other Linux packages it only tells you, with a link to get it. Turn the check off in File > About RSMPS.

**Support:** RSMPS is free. After each install or update the app offers (ticked by default, one click to skip) to open <https://fund.scorpy.rip>, where you can give once or monthly. File > Support RSMPS… opens it any time.

The desktop app does not include FFmpeg. ProRes-compatible export and video with transparency need the optional FFmpeg
add-on (Plugins > Add-ons): on Windows and Mac it downloads a ready-made build only when you ask, or you can point the app at an
FFmpeg you already have. The command line below can do the same with your own FFmpeg. The phone link runs inside the
desktop app.

**More formats through FFmpeg.** With the FFmpeg add-on the Output node's video codec list gains Editing (ProRes-compatible Proxy to XQ,
DNxHR-compatible, CineForm-compatible), VJ software (DXV-compatible), Lossless (Animation, FFV1, UT Video, uncompressed 10-bit and RGBA),
Delivery (H.264 / H.265 by quality or all-intra, AV1, VP9 with alpha), Animated WebP and AVIF, Legacy (VP8, MPEG-2, MPEG-4), DPX and JPEG 2000 pictures
and MP3, Opus, Vorbis and ALAC sound. These are written by **your own FFmpeg**, never by code shipped with RSMPS, and a format is enabled only when your FFmpeg
reports its encoder (otherwise it reads "not in this FFmpeg"). HAP, Motion JPEG, PNG MOV, GIF and the picture and sound formats in the table above are written by the app itself and need no add-on. Names such as ProRes, DXV, DNxHR and CineForm belong to
their owners: the "-compatible" files follow the format but are not made by those companies' software.

**For VJ software.** DXV-compatible export (Resolume's own format, no transparency, large files) is written by the desktop
app's FFmpeg add-on when that FFmpeg has the DXV encoder; pick "VJ software" in the Output's For setting and it chooses DXV-compatible,
else ProRes-compatible 422 HQ. Without FFmpeg (the web version), export H.264 or VP9 with **All key frames** on and convert
the file in Resolume Alley, or choose HAP if your VJ software supports it (HAP is supported by many VJ and media-server applications; check your
software's documentation). The preset never picks HAP by itself. DXV output is written by FFmpeg, not by Resolume software: test your file in Resolume before a show.

**Splat from Video (desktop app, optional add-ons).** The Splat from Video node turns a clip or a photo set into a 3D
Gaussian splat scene and gives back the original camera move. It runs two separate open-source programs on your computer:
COLMAP (BSD-3-Clause, finds the cameras) and Brush (Apache-2.0, trains the splats). They are large (130 to 415 MB downloads),
not code-signed on Windows, and never included or downloaded by themselves: install them in Plugins > Official add-ons
(pinned versions checked against a SHA-256) or locate copies you already have. Nothing is uploaded. See
[docs/SPLATS.md](docs/SPLATS.md) for what footage works. Camera Tracker (desktop app) also uses the optional COLMAP add-on; see [docs/CAMERA_TRACK.md](docs/CAMERA_TRACK.md).

**Optional AI model (browser and desktop).** The **AI Depth** node makes real depth maps with Depth Anything V2 Small
(Apache-2.0, 50 MB). The model is not part of RSMPS and is never downloaded by itself: Plugins > AI models has a Download
button, and only pressing it fetches the file from huggingface.co (a pinned version, checked against a known SHA-256 before
it is used). It runs locally on your own GPU through WebGPU (on the processor, slowly, if there is no WebGPU); **nothing is
uploaded**. For much finer depth, set the node's **Model** to **Large** (Depth Anything 3 Mono Large, Apache-2.0, a 352 MB download). The larger Depth Anything V2 models are non-commercial and are not offered. The command line cannot run it: it
uses a result you made in the app, or the quick Depth from Image guess. Credit: "Depth Anything V2 Small © the Depth
Anything authors, Apache-2.0"; the runtime is [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT).

**Neural cloth solver (switched off for now: it was too slow and could freeze phones; nothing is downloaded and the normal cloth is always used).** Flag, Cape and Cloth have a Solver setting (Advanced settings): XPBD is the normal cloth, Neural makes finer, more natural folds and is much slower. Neural needs a 0.5 MB model file (the NeDO weights, Apache-2.0). It is never downloaded by itself: the Flag, Cape or Cloth panel and Plugins > AI models have a Download button, and only pressing it fetches the file from raw.githubusercontent.com (a pinned commit, checked against a known SHA-256 before it is used). It runs locally on your own GPU; **nothing is uploaded**. Credit: Neural Deformable Optimizer, Zhou, Zhou, Cao, Macklin, Chen (2026), Apache-2.0. Until it is downloaded the cloth moves with XPBD.

The **AI Style Transfer** node (a transition that repaints one shot in the style of the next) uses AdaIN (MIT, two files,
27 MB together) under the same rules: downloaded only when you press Download in the node's panel or in Plugins > AI
models, a pinned version checked against known SHA-256 sums, run locally, nothing uploaded. It is rendered once in a job
and stored with the project. Credit: "AdaIN style transfer, weights © Naoto Inoue, MIT; encoder from VGG-19 © Visual
Geometry Group, University of Oxford".

The **AI Mask** node (tap the thing you want to cut out) uses SlimSAM-77 (Apache-2.0, two files, 21 MB together) under the same
rules: downloaded only when you press Download in the node's panel or in Plugins > AI models, run locally, nothing uploaded.
Credit: "SlimSAM-77 © the SlimSAM authors (based on Segment Anything by Meta AI), Apache-2.0; ONNX export by Xenova".

**Match Cut**'s Custom region pattern (draw around anything, find the most similar thing in every picture) uses DINOv2 small
(Apache-2.0, 44 MB) under the same rules: downloaded only when you press Download in the node's panel or in Plugins > AI models,
run locally, nothing uploaded. Credit: "DINOv2 small © Meta Platforms, Inc., Apache-2.0; ONNX export by onnx-community".

## Command line

Batch rendering without a browser, including formats browsers cannot encode (ProRes-compatible 4444 with alpha):

```bash
npm run cli -- render my-graph.rsmps.json sprites/ --out out/
npm run cli -- nodes          # every node with its sockets and parameters
```

Video input and the formats marked FFmpeg in the table above (H.264, ProRes-compatible ...) need ffmpeg: the optional `@ffmpeg-installer/ffmpeg` dependency, or
your own on PATH or in `$FFMPEG_PATH`. HAP, Motion JPEG, GIF, QOI, TIFF, OpenEXR, WAV, FLAC and the other formats the app writes itself, still images, image sequences
and sprite sheets do not. `rsmps formats` lists every format with its route and whether it works on your machine. See [docs/CLI.md](docs/CLI.md).
The showcase renders above were made this way.

## Documentation

The [wiki](https://github.com/GustafMos/rsmps/wiki) is the easiest way in: short pages, all the guides below, and an entry for every node with its version history and known limitations. It is built from this repository.

| | |
| --- | --- |
| [docs/ENGINE.md](docs/ENGINE.md) | How the engine works and how to add a node (start here to contribute) |
| [docs/PLUGINS.md](docs/PLUGINS.md) | Writing and installing plugins |
| [docs/CLI.md](docs/CLI.md) | Command-line rendering |
| [docs/MCP.md](docs/MCP.md) | Tell an AI assistant what look you want and get a link that opens the finished graph |
| [docs/FORMATS.md](docs/FORMATS.md) | Every output format: what it is good for, what writes it, sizes to expect |
| [docs/PRINT_AND_SCAN.md](docs/PRINT_AND_SCAN.md) | Printing frame sheets and scanning them back |
| [docs/LIVE_INPUT.md](docs/LIVE_INPUT.md) | Camera In, Stream In, phone inputs and Crowd Cameras |
| [docs/ANDROID.md](docs/ANDROID.md) | RSMPS on Android: the installable app and the Android build |
| [docs/CAMERA_TRACK.md](docs/CAMERA_TRACK.md) | Camera Tracker: follow the camera of a clip so a 3D object stays put in the shot |
| [docs/CHARACTERS.md](docs/CHARACTERS.md) | 3D Character: a character with bones that moves like a person, plus ragdolls |
| [docs/CLOTH.md](docs/CLOTH.md) | Cloth and the Flag, Cape and Cloth nodes |
| [docs/FIRE_SMOKE.md](docs/FIRE_SMOKE.md) | Fire, smoke and explosions in 3D |
| [docs/GAME_ASSETS.md](docs/GAME_ASSETS.md) | Game assets: sprites, sheets, tiles and palettes |
| [docs/MOCAP.md](docs/MOCAP.md) | Motion capture from a camera or video with Body Pose |
| [docs/MODELS_3D.md](docs/MODELS_3D.md) | Putting several 3D models in one picture with a 3D Scene |
| [docs/RECIPES.md](docs/RECIPES.md) | Ready-made looks and how they are built |
| [docs/SPLATS.md](docs/SPLATS.md) | Splat from Video: turn a clip into a 3D scene you can fly through |
| [crowd-relay/README.md](crowd-relay/README.md) | The small relay that lets audience phones find your app (Crowd Cameras) |
| [src/engine/audio/README.md](src/engine/audio/README.md) | Audio and MIDI nodes, and driving pictures with sound |

## Layout

```text
src/engine/   the engine: node contract, evaluator, GPU helpers, all nodes, audio
src/io/       media library, playback, export, plugins, project files, print/scan
src/ui/       the React interface (generated from node definitions)
src/cli/      headless renderer
src/mcp/      the MCP server that lets AI assistants build graphs
src/play/     the player for games exported as web games
crowd-relay/  the small Cloudflare relay for Crowd Cameras
android/      the Android app (a wrapper around the web app)
desktop/      the Electron shell
scripts/screenshots/   regenerates the pictures in this README
```

## Tests

```bash
npm run check   # typecheck + all tests
```

Node tests run on the real GPU through headless WebGPU, so a passing test also proves the shader compiles.

## Regenerating the pictures

Build once with the editor handle the scripts drive (no dev server is needed; `npm run dev` in another terminal also works, then leave out `--dist`):

```bash
VITE_RSMPS_QA=1 npx vite build --outDir /tmp/rsmps-shots --emptyOutDir
npx electron scripts/screenshots/capture.mjs --dist /tmp/rsmps-shots    # UI screenshots (hidden window, separate in-memory profile)
node scripts/screenshots/optimize.mjs           # keep each screenshot small
npx electron scripts/screenshots/responsive.mjs --dist /tmp/rsmps-shots --scenes scripts/screenshots/qa-scenes.mjs   # QA pass over the desktop layout: PNGs and qa-report.json in the OS temp folder
node scripts/screenshots/make-graphs.mjs        # the small graphs behind the looks
node scripts/screenshots/render-showcase.mjs    # looks.png and anim-crt.webp
npx electron scripts/screenshots/video-to-webp.mjs my-scan.mp4 --webp docs/screenshots/scan-example-1.webp --dur 4 --fps 15
```

The last command turns a video into a looping animated WebP with Electron's decoder (no ffmpeg needed); add `--contact sheet.png` to preview a video as a grid of frames.

The capture uses only generated content, `test-assets/` and the author's base picture in `scripts/screenshots/assets/`; nothing from your own projects or library.

## Known limitations

- WebGPU is required; there is no fallback for browsers or machines without it.
- The microphone and MIDI devices are live-only. For export, record the take (the Audio Timeline node records audio and MIDI); a
  recorded take exports like any other clip.
- Camera In, Stream In and Phone Camera pictures are live-only too: press Record on the node to save the picture as a clip in
  Media, then use that clip with Media In to render it (picture only, no sound).
- ProRes-compatible, DXV-compatible and the other FFmpeg formats need FFmpeg: the optional add-on in the desktop app, or your own FFmpeg on the command line. FFmpeg is never bundled.
- HAP, GIF and the other formats the app writes itself have been checked by decoding the files with FFmpeg and with the app's own test decoders. Playback in VJ and media-server software has not been tested: check that your software plays the HAP variant you export.
- Motion JPEG in the browser is encoded through the browser's canvas; in a hidden window it was measured at about one second a frame, so give it a visible tab for long clips.
- Splat from Video works only in the desktop app with the COLMAP and Brush add-ons, needs a graphics card Brush can use, and needs footage with real camera movement around a still, textured subject. It has been measured on synthetic scenes only; real phone footage will often be harder (docs/SPLATS.md). The command line cannot run it.
- AI Depth (optional) needs a 50 MB model you download yourself and runs on your GPU (about 40 ms a frame on an RTX 3080) or, without WebGPU, on the processor (about 3 s a frame). Depth from Image, subject extraction, the detectors and the tracker are classical methods, not neural networks: expect touch-ups when subject
  and background share colors, and occasional id swaps when tracked objects cross.
- The phone link needs the desktop app or `npm run dev:lan`; the hosted page cannot run it.
- Error-diffusion dithers fall back to an ordered pattern on very large images.
- The desktop builds are unsigned. The installed Windows app and the Linux AppImage update themselves; the Mac and other builds only tell you a new version exists. The macOS and Linux builds come from CI and have had less
  testing than the Windows one.
- Physics, cloth, liquid, fire and smoke, characters and animal features are new. They have mostly been checked in automated tests, not yet widely on real phones and graphics cards.

## Credits

RSMPS stands on the shoulders of open-source work. See [CREDITS.md](CREDITS.md) and
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for full links and licenses.

Special thanks to:

- **Yogthos** — [pixel-mosaic](https://github.com/yogthos/pixel-mosaic) (MIT), the edge-aware pixelation inspiration.
- **Robert Kist** — [Ditherista](https://github.com/robertkist/ditherista) and [libdither](https://github.com/robertkist/libdither), the dithering catalog inspiration.
- **Vanilagy** — [Mediabunny](https://mediabunny.dev) (MPL-2.0), browser media I/O.
- **Björn Ottosson** — [OKLab](https://bottosson.github.io/posts/oklab/) (MIT).
- **MaxK1920** — [stardetect](https://github.com/MaxK1920/stardetect), the inspiration for the Detect & Track nodes (no code is shared; RSMPS uses its own classical detectors).
- **Daniel Greenheck** — [ez-tree](https://github.com/dgreenheck/ez-tree) (MIT), the Tree node's growing.
- **Spu7Nix** — [obamify](https://github.com/Spu7Nix/obamify) (MIT), the idea behind Rearrange Pixels: moving one picture's pixels so they form another, drawn as gap-free cells. RSMPS's code is its own.
- **Quaternius** — Universal Animation Library (CC0), the ready-made human moves.
- **Poly Haven** — [skies](https://polyhaven.com) (CC0).
- **Dimforge** — [Rapier](https://rapier.rs) (Apache-2.0), the physics engine.
- **Google MediaPipe** — Apache-2.0 models for Body Pose, Face Capture, Person Mask and the Animal Pose finder.
- **GGBotNet** — the Pixeloid font (OFL).
- The pixel-art community behind the PICO-8, Sweetie 16, Endesga 32, DawnBringer 16 and Game Boy palettes.

**Not affiliated.** RSMPS is an independent project. It is not affiliated with, sponsored by or endorsed by Blackmagic Design, the Blender Foundation, Adobe, Ableton, Apple, Sony, ARRI, Panasonic, Samsung, Kodak, the Academy of Motion Picture Arts and Sciences, Vidvox, or any other company, product or creator mentioned here. DaVinci Resolve, Fusion, Blender, Adobe Color, Ableton Live, ProRes, Resolume, DXV, DNxHR, CineForm, S-Log3, LogC, V-Log, Samsung Log, Cineon, DaVinci Intermediate, ACES and HAP are trademarks of their respective owners. They are named only to describe what inspired this tool or what it works with. Adobe Color inspired Palette Studio; Blender's shader nodes and DaVinci Resolve's Fusion page inspired the node workflow.

---

## Support my cats

If you want to support me and my projects, help me fund tasty anti-allergenic food for my two cats, **Carla-Mittersteig von Starhemberg** and **Rosa-Luxemburg von Starhemberg**. <3 Thank you!

**GitHub Sponsors:** <https://github.com/sponsors/GustafMos> · **Ko-fi:** <https://ko-fi.com/ripscorpy> · **Support page:** <https://fund.scorpy.rip>

Want to help shape RSMPS? [Join the Discord](https://discord.gg/C7T4VwdD88).

---

## License

MIT. See [LICENSE](LICENSE). Third-party dependencies retain their licenses; Mediabunny is MPL-2.0 and is used unmodified as a dependency. Fonts, models and data shipped with the app keep their own licences; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
