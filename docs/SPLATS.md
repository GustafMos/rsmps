# Splat from Video

The **Splat from Video** node (category Generate, desktop app only) turns a clip or a photo set into a 3D Gaussian splat scene that you can
fly through, and gives back the camera move of the original shot as a Camera output. It is a process node: until you press
**Reconstruct** the clip passes through unchanged, so the graph keeps playing. To follow only the camera of a clip (no splats, for adding 3D objects or for Blender), see [Track Camera](CAMERA_TRACK.md).

## What happens when you press Reconstruct

1. **Frames are chosen** (renderer, `src/engine/lib/frame-select.ts`). Up to 4 x *Frames* candidate moments of the clip (or of *Use from* /
   *Use until*) are looked at small. The camera's "distance travelled" is measured from frame to frame (exposure changes do not count),
   and the picks are spread evenly along it: a stretch where the camera stands still gives no frames, a fast stretch gives more. In each
   stretch the sharpest candidate wins (variance of the Laplacian), which drops motion-blurred frames. The picked frames are pulled through
   the graph, so anything upstream (crop, color, stabilize) applies, made at most *Max side* pixels and sent as JPEG (quality 0.92).
   A photo set (*Photos*) is used as is, in its order.
2. **COLMAP** (`feature_extractor`, then `sequential_matcher` for video or `exhaustive_matcher` for photo sets of up to 150 pictures,
   then `mapper` or `global_mapper`, then `image_undistorter`) finds where the camera was for every frame. One SIMPLE_RADIAL camera
   for a clip; the frames are undistorted to a pinhole camera before training.
3. **Brush** trains the splats on those frames and cameras (spherical harmonics degree 1, which is what the viewer draws).
4. The result is moved into this tool's frame (y up; `src/engine/lib/colmap.ts`) and stored with the project: the splats as a standard
   3DGS `.ply` (`comment up +y`, so it also opens correctly in a Gaussian Splat node) and the solved cameras as a camera path keyed by clip time.

The node then renders the splats with exactly the view and look settings of Gaussian Splat. Its **Solved camera** output is the original
camera at the current time, carried through the node's own transform: wire it into the node's Camera input to see the scene from the
original move, or into another 3D node to composite 3D objects into the footage (match-moving).

## Footage that works, footage that fails

Works best:

- a **20 to 60 second walk around** a still subject (an object on a table, a statue, a room corner), the camera always moving sideways;
- sharp frames: good light, slow movement, no digital zoom; locked exposure and focus if your phone allows it;
- plenty of texture (wood, stone, print, plants, clutter).

Fails or gives poor results, with the message you will see:

| Footage | What happens |
| --- | --- |
| The camera only turns on the spot (a pan) | COLMAP "solves" it but there is no depth. Refused: "The camera hardly moved sideways (it only turned)." Measured on a synthetic pan: parallax 0.14 (an orbit is about 1.6). |
| Plain surfaces, sky, water, heavy blur | "No two frames share recognisable detail, so no camera could be placed." |
| No good start | "COLMAP found no good starting pair of frames: the camera must MOVE sideways..." |
| Only part of the clip is placed | A warning: "Only N of M frames could be placed; the rest are left out." |
| Moving people, cars, leaves, reflections, screens | Smears and floaters in the splats (the method assumes a still scene). Crop them away or film without them. |
| Views far from where the camera went | Holes and fog. Splats only know what the camera saw: an arc of 100 degrees gives a good scene inside that arc and a poor one behind it. |
| Not enough graphics memory | "Brush ran out of graphics memory." Use Draft, fewer frames or a smaller Max side. |

## Measured on synthetic scenes (stage 0, Windows 11, RTX 3080, COLMAP 4.2.1 without CUDA on 4 CPU threads, Brush 0.3.0)

There was no real phone footage in these tests. The test scenes are ray-traced (a textured floor, boxes, spheres; 640x480 or 640x360) with
exactly known cameras, so every number below compares with the truth.

| Scene | Frames | COLMAP | Placed | Rotation error | Position error | Training | Held-out PSNR / SSIM |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Orbit, photo set | 48 | exhaustive + incremental: 4 s + 59 s + 5 s | 48 / 48, 0.42 px | 0.05 deg mean, 0.11 max | 0.07 % of the orbit radius | 10,000 steps 88 s | 24.8 dB / 0.90 |
| Same, through the node (frame selection, the real client and main-process module) | 47 | sequential + incremental | 47 / 47 | | 0.29 % RMS | Normal, 144 s for everything | 24.4 dB (23.7 to 25.1) / match-move 22.6 and 23.8 dB |
| 100 degree arc ("video") | 60 | sequential + incremental: 5 s + 26 s + 13 s | 60 / 60, 0.36 px | 0.20 deg mean | 0.04 % | 10,000 steps | 19 dB inside the arc, 12-15 dB behind it |
| Handheld-style: wandering 160 degree walk, shake, motion blur, exposure drift | 130 | sequential + incremental: 13 s + 51 s + 54 s | 130 / 130 | 0.15 deg mean, 0.27 max | 0.2 % | Normal, 103 s (222 s for everything) | 19-22 dB inside the walk, 15-16 dB behind it |

Other findings that set the defaults:

- **COLMAP's no-CUDA build hangs** (no output for 5 minutes) when asked for GPU feature extraction. The pipeline always asks it for CPU;
  only the CUDA build (a separate add-on) is asked for GPU. The CUDA build itself was not tested.
- Global and incremental solving were equally accurate here (global 0.03-0.17 deg, incremental 0.05-0.20 deg). Incremental is the default.
- Exhaustive matching in blocks of 10 took twice as long as one block (118 s against 59 s for 48 frames); blocks of 25 are used.
- Brush trained at degree 3 and drawn at degree 1 scored 0.7 dB lower than training at degree 1: the pipeline trains degree 1.
- **"Fade tiny splats" (Mip-Splatting compensation) was wrong for trained files**: with it on, held-out views scored 22.2 dB / 0.82
  instead of 24.8 dB / 0.90. It is now off by default in Gaussian Splat too.
- **Min opacity 0.02** (Gaussian Splat's default) punched holes in the trained sky (21.2 dB instead of 24.4 dB through the node), so
  Splat from Video defaults to 0.

## From a 3D Scan (experimental)

A scan taken with the phone already knows where the phone was for every photo, so COLMAP does not have to solve the cameras. The photos
and positions come from the **3D Scan** node (Android Chrome, AR view); the desktop app does the rest.

**On the phone.** Add a 3D Scan node, open its inspector and press *Scan an object*. Aim at the surface beside the object and tap, fit the dome
to the object, press Start and walk slowly all the way round, then lower and higher. Coverage needed: at least about 40 photos, neighbouring
photos no more than about 15 degrees apart, at least two heights (the panel's coverage map shows what is missing; red = no photo from there).
Keep the object still, the light even, and the photos sharp. Then press **Save scan for a computer**: one zip file is downloaded.

**On the computer.** Open RSMPS (the desktop app), add a 3D Scan node and press **Load scan file** (pick the zip), or scan straight into it with
**Scan with a linked phone**. The photos go into Media and the node holds the scan. Select the 3D Scan node and press **Make 3D** in its
inspector (COLMAP and Brush must be installed under Plugins > Official add-ons). It takes minutes; the node then shows the 3D scene, and
you can move, turn and resize it like a Gaussian Splat. Wire a Camera into the node to look through your own camera; its optional *Depth* and
*Solved camera* outputs are there when you ask for them. *Quality* (Draft, Normal, High) and *Refine cameras* are under Make 3D in the node's
settings. *Refine cameras* corrects small errors in the saved positions; it is Automatic by default: on for a room scan (phone tracking drifts
across a room), off for an object. Until Make 3D has run, or after the scan or the quality changed, the node shows the photo slideshow as before.

On a phone or the web the button explains that making the 3D model runs in the desktop app: send the scan to the computer (Scan with a linked
phone, or Save scan for a computer and Load scan file there).

Do not wire the 3D Scan's Picture into Splat from Video's Clip input: that is only a slideshow, so the phone's camera positions are lost and
rooms come out badly. Splat from Video still opens old projects that chose a scan in its own panel (a hidden setting), and warns when its Clip is
wired from a 3D Scan.

**What happens.** The photos are sent like a photo set; the saved camera model is written as a COLMAP text model (PINHOLE, one image per
photo, world-to-camera poses in metres, object centre at the origin; conventions in `src/engine/lib/scan-export.ts`, proved by
`scan-export.test.ts`). COLMAP then runs `feature_extractor`, a matcher (exhaustive up to 150 photos, or up to 300 for a room scan, where pairs across the whole circle close the loop when you turn all the way round; else sequential), and
`point_triangulator` with that model as input instead of `mapper`; with *Refine cameras* also `bundle_adjuster`. The usual
`image_undistorter` and Brush steps follow, unchanged. If the triangulation fails or finds hardly any points, the job says "The saved camera
positions did not fit the photos; solving them from the pictures instead." and continues with the normal solver on the same photos.

**Scanning a room (experimental).** Press *Scan a room* instead. Stand near the middle of the room, press Start, turn slowly all the way round,
look up at the ceiling and down at the floor, then step sideways about a metre and do it again, three spots in all. The scan is stored with
`mode: "room"` (old scans have no mode and are objects). Coverage there means: for each of about three spots you stood at, how much of the way
round (12 parts), up (4) and down (4) was photographed from there; one spot alone is at most a third (`src/engine/lib/scan-room.ts`).
In the package, the world is centred on the middle of where the phone stood (floor plan only, heights unchanged) instead of on an object,
the depth points are not cut to a ball, `transforms.json` carries `"rsmps_scene": "room"` and the README says it is a room (an unbounded
scene, no object crop). Splat from Video sends `scene: room` to the add-on; the add-on does no object crop or centring in either mode, so it
only words two warnings differently (the camera must move between spots, not only turn). The result opens INSIDE the room: with no camera wired,
the first photo's position and direction are the view (`roomStartCamera` in `splat-train.node.ts`); near plane and "Fit to view" are unchanged
(the near plane is 0.02 scene units, about 6 cm in a 3 m room after fitting).

**Scan with a linked phone.** Instead of saving a zip on the phone and loading it, you can run RSMPS on the computer and scan with a phone that is
linked to it over the same network: select the 3D Scan node and press *Scan with a linked phone* (the phone's steps are in LIVE_INPUT.md, "3D scan with
a linked phone"). The photos and positions arrive in the node as they are taken, with live coverage on the computer, and the finished scan is one undo
step. If the link drops, the photos that arrived are kept and usable. The scan is the same as a local one, so Make 3D works unchanged.
A linked phone can scan an object or a room: the phone page has Scan an object and Scan a room, and a room scan arrives in the node as a room scan, with room coverage.

**Not verified.** COLMAP and Brush were not available when this was written: the argument lists are tested, and the steps are tested
against fake programs, but the real `point_triangulator` / `bundle_adjuster` options and output were not run. If a COLMAP version rejects an
option, the job falls back to the normal solver and shows the sentence above; the job's log (`logs/triangulate.log` in the job folder) has
the reason.

**Without the desktop app.** The zip also opens directly in other tools: it holds `images/`, a COLMAP text model in `sparse/0/`, a
`transforms.json` and a `README.txt` with copy-paste commands for COLMAP with known poses, Brush, nerfstudio and gsplat.

## Render style: Clean or Streaky

Gaussian Splat (and Splat from Video, Scan 3D) have **Render style** first in the Look section. Trained scenes usually hold some needle-thin splats and a few huge ones close to the camera, which show as long streaks and smudges. **Clean** (the default) tames them; **Streaky** draws every splat exactly as stored, the painterly look of earlier versions. Projects saved before this option existed open as Clean.

Clean does four things (shader `splat-wgsl.ts`, numbers in `fr` slot 15: z = style, w = limit): (1) in 3D, the longest axis of a splat is capped at *Streak limit* times its middle axis, so flat disks stay flat and only needles shorten; (2) on screen, the long radius is capped at 1.5 times the limit times the short radius; (3) a splat whose long radius is more than 35 percent of the shorter frame side fades out smoothly, gone at twice that; (4) opacity is capped at 0.99. *Streak limit* (1.5 to 20, default 4) only shows in Clean. Streaky takes the unchanged code path. Picture to Splats keeps Streaky.

## Saving splats as a file

Gaussian Splat, Splat from Video and Picture to Splats have a **Save splat file** section in the inspector (and a "Save splat file (.ply)" item in the node's right-click menu). It writes the splats as a standard 3D Gaussian Splatting `.ply` (binary little endian, opens in most splat apps) or a compact `.splat` (32 bytes per splat, for web viewers), and downloads it. Code: `src/engine/lib/splat-export.ts` (maths and writers), `src/ui/store/splatExport.ts` (gathers the inputs), `src/ui/inspector/SplatExportPanel.tsx`.

- **Apply my changes** (Gaussian Splat and Splat from Video, on by default) writes the node's fit, up axis, move, turn and scale into the positions, rotations and sizes, drops the splats the node hides (Min opacity, crop), and bakes Splat size, Opacity, exposure, saturation and tint. Off: the splats as loaded. Not baked: spin, Max splats (the file keeps every splat), the Soft / Sharp / Square look.
- Colour that changes with the viewing angle (degree-1 spherical harmonics) is kept only when nothing turns or recolours the splats; otherwise it is left out and the panel says so. The .splat type never holds it.
- A baked file is written y down with `comment up -y` (the trainers' convention: other apps show it upright, and this app turns it back). To load it back here at the same place, turn Fit to view off on the loading node.
- Picture to Splats makes its splats on the GPU. The save reads the wired picture, depth and capture camera back and rebuilds the same splats on the CPU (`pictureToSplats`, a port of the picture vertex shader; a test compares its picture with the node's). A paper-thin splat (Thickness 0) is saved with a thickness of 2 percent of a cell. Opacity above 1 is saved as 1.

## What you need

- The **desktop app**. The web version cannot start programs on your computer; the node says so. The command line cannot run it either.
- The **COLMAP** add-on (Windows: 128 MB download, about 230 MB unpacked; macOS Apple silicon: 83 MB), or **COLMAP (NVIDIA)** (Windows only,
  415 MB, needs an NVIDIA card), and the **Brush** add-on (Windows 159 MB, macOS 41 MB, Linux 44 MB). COLMAP has no Linux download: install it
  with your package manager and press Locate. All are installed only when you press Install in Plugins > Official add-ons; each download is
  checked against a pinned SHA-256 and size, and the program is re-checked before it runs. The Windows programs are not code-signed: your
  antivirus may scan them the first time (COLMAP's first start took about 30 s).
- A **graphics card Brush can use** (Vulkan on Windows and Linux, Metal on macOS). Tested: NVIDIA RTX 3080 (Vulkan). Not tested: AMD,
  Intel, Apple.
- **Disk space**: the job checks for at least 2 GB plus 12 times the size of the frames before it starts.
- **Time**: Draft (3,000 steps at up to 960 px) took 27-33 s of training for 48 frames, Normal (10,000 steps, up to 1280 px) 90-150 s, High
  (30,000 steps, up to 1600 px) several times longer, plus COLMAP (1-2 minutes for 50-130 frames on the CPU). Real footage at 1280 px will
  take longer than these 640 px tests.

## Where the files live

Everything runs on your computer; nothing is uploaded.

- Add-on programs: `<app data>/addons/colmap/4.2.1/`, `<app data>/addons/brush/0.3.0/` (Plugins > Official add-ons > Remove deletes them).
- Work folders: `<app data>/splat-train/jobs/<id>/` while a job runs; deleted when its result was read (a failed job keeps its logs until the
  next start of the app or 24 hours).
- Kept camera solutions (*Keep poses*): `<app data>/splat-train/cache/`, the last 3 frame sets.
- Brush's GPU tuning cache: `<app data>/splat-train/brush-home/`.
- The trained splats and the camera path: stored with the project, like a bake.

## Licenses

COLMAP is BSD-3-Clause (its Windows archive also contains libraries under their own licenses, such as Qt under LGPL-3.0); Brush is
Apache-2.0. Neither is part of RSMPS, and both run as separate programs. Not used, for license reasons: the INRIA 3DGS reference code
(non-commercial), OpenSplat (AGPL), gsplat (needs Python and PyTorch), VGGT / MASt3R (gated or non-commercial weights). See
THIRD_PARTY_NOTICES.md.

## For developers

- Pipeline: `desktop/addons/splat-train.mjs` (argument arrays, progress parsing from recorded logs, error mapping, process-tree kill,
  timeouts, disk check, cache), endpoints `/__rsmps/splat-train` in `desktop/main.mjs`, client `src/io/splat-train.ts`, node
  `src/engine/nodes/generate/splat-train.node.ts`, coordinates `src/engine/lib/colmap.ts`, shared view code `src/engine/lib/splat-scene.ts`.
- Tests: `desktop/addons/splat-train.test.mjs`, `desktop/addons/manager.test.mjs`, `src/engine/lib/colmap.test.ts` (a recorded COLMAP solve
  against the truth), `src/engine/lib/frame-select.test.ts`, `src/engine/nodes/generate/splat-train.test.ts`. The last one has an opt-in end
  to end run with the real programs: set `RSMPS_SPLAT_E2E` (a folder with `scene/orbit`, `scene/heldout`, `scene/cameras.json`),
  `RSMPS_COLMAP` and `RSMPS_BRUSH`. The synthetic scene generator used for stage 0 is not part of the repository.

## Walking around in a splat (Walk Controls)

Select a Gaussian Splat (or a Scan 3D that has been made into 3D) and press **Walk around** in its inspector. That adds a **Walk Controls**
node, wires it between the splat and whatever camera it had (ordinary wires you can see and cut, one undo step) and turns walking on.
Then: **W A S D** move, **drag in the picture** to look, **Q / E** go down / up, **Shift** runs, **Esc** stops. The arrow keys also work (up and
down move, left and right turn). On a phone a joystick appears bottom-left of the viewer; drag anywhere else to look.

- *Movement*: **Walk** stays on the ground however you look; **Fly** goes where you look (phones then get up / down buttons).
- The spot you walked to is stored in the node's numbers (Sideways, Up, Forward, Turn, Look up), so it is saved and exports the same. **Reset** goes back to the start.
- The whole walk is one undo step. Keys can be changed under **Keys** in the node.
- Wire the node's Camera output into any 3D node's Camera input to move that object's view too; give each camera its own Walk Controls node.
- Recording a walk as keyframes is not built in; the numbers are ordinary settings, so anything that records setting changes can use them.

Developer notes: the node (`walk-controls.node.ts`, maths in `engine/lib/walk.ts`) never sees the keyboard. Live control is `ui/viewer/WalkDriver.tsx`,
using the pure functions in `ui/lib/walkMove.ts`; it writes the node's params once per animation frame inside one `beginHold` / `endHold`.
