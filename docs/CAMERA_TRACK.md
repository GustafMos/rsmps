# Camera Tracker

The **Camera Tracker** node (category Transform, desktop app only) follows the camera of a clip, so you can add a 3D object that stays put in the
shot ("match moving"), or take the camera into Blender. It is a process node, like Stabilize and Splat from Video: until you press **Track** the
clip passes through unchanged, so the graph keeps playing.

It runs the **COLMAP** add-on on your computer and nothing else: no Brush, no splat training, nothing leaves the device. Either build of the
add-on works (Plugins > Official add-ons).

## Use it, in steps

1. Add **Camera Tracker** (search "track", "match move" or "blender") and wire your clip into **Clip**. The node says "Wire a clip, then press Track"
   until you do, then "Press Track".
2. Press **Track** in its settings. It takes a few minutes for a short clip and runs while you keep working. The node then says
   "250/300 frames · 0.4 px" on the node face (the panel spells it out).
3. **Show track points** is on: small green dots on the footage are the points the tracker locked on to. They should stay stuck to the scene as
   the camera moves. If they slide around, the track is not good (see "Footage that works").
4. Press **Put a 3D object in this shot**. One undo step adds a 3D Object (a cube) standing on the floor in view of the first frame, wires the
   Camera output into its Camera input and the footage into its "Size from", and layers it over the footage in a **Stack Layers** node, which is
   then shown. All of it is ordinary wires you can see, select and cut; nothing else in the project is touched. Press it again for another object.
   More objects can also be ticked into the list "Objects in this shot": a camera only affects the objects wired to it.
5. **Adjust** (only if something looks off):
   - **Floor height**: if an object floats above the ground in the footage make it lower, if it sinks into the ground make it higher.
   - **Turn**: turns the whole scene round the floor, to change which way is forward for the objects you add.
   - **Scale**: how big the scene is. 1 is the size the tracker guessed: the camera about 1.5 units above the floor. Nothing in a clip says how big
     the room is, so this is a guess; raise it to make objects look smaller in the shot.
   Set Adjust before you press Put a 3D object in this shot: the object is placed with the values it has then.
6. **Save for Blender** (inspector, or right click the node) writes a `.glb` file. See "Blender" below.

**Every 2nd frame** (next to Track) tracks half the frames and fills in the frames between (rotation slerped, position lerped): use it for long
clips. A clip of more than 600 frames says so before you start and suggests it, or a shorter part of the clip. **Advanced** holds Max side (the
size frames are tracked at, default 1280 px on the long side), Matching (Automatic compares neighbouring frames, which is right for video; "Compare
every pair" is slow and only helps when the camera comes back to places it has been) and Use from / Use until.

If COLMAP could not place some frames, the panel says "N of M frames tracked" and which seconds failed ("could not place 2.4 s to 3.1 s"); the
camera holds across those seconds, filled in from the frames around them.

## What the node gives

| Output | What it is |
| --- | --- |
| **Picture** | the footage passed through, with the tracked points drawn over it when Show track points is on |
| **Camera** | the solved camera at the current time: field of view, lens shift, position and direction, in this tool's frame (y up), with its **floor at y = 0** (`ground`), so a 3D Object's Ground shadow lands on the tracked floor |

The Camera output follows the wiring rule like every camera: it affects only the nodes wired to it, and several Track Cameras can live in one
project, each with its own objects.

## Footage that works, and footage that does not

Works: a camera that **moves through** the scene (walking, a slider, a gimbal, a drone, a car), sharp frames, plenty of texture (floors with grain,
brick, foliage, furniture), a mostly still scene, a fixed lens (no zoom during the shot).

Fails or drifts:
- **A camera that only turns on the spot** (a tripod pan): there is no depth to solve. COLMAP says "found no good starting point".
- Plain walls, sky, water, glass, mirrors, and heavy motion blur: nothing to lock on to.
- Large moving things (crowds, traffic) filling the frame. Small ones are ignored.
- Zooming during the shot, and fast rolling-shutter wobble.
- Clips cut together from several shots: track each shot on its own (Use from / Use until).

The lens is COLMAP's SIMPLE_RADIAL camera (one focal length and one distortion number, the same for the whole clip). The **dots** follow the distortion, so
they sit on the footage. The **Camera** output and the Blender camera are the plain pinhole, without distortion, as every camera in this tool is: with
phone footage the difference is small, near the corners of a wide-angle lens it can be a few pixels.

## What happens when you press Track

1. Every frame of the clip (or every 2nd; or the part chosen with Use from / Use until) is pulled through the graph, so anything upstream (crop,
   colour, Stabilize) applies, made at most *Max side* pixels and sent to the desktop app as JPEG (quality 0.92).
2. **COLMAP** (`desktop/addons/camera-track.mjs`): `feature_extractor` (one SIMPLE_RADIAL camera for the whole clip), `sequential_matcher`, `mapper`.
   No undistorter, no Brush. Progress is read from the program's log. Cancelling kills the whole process tree.
3. The solved cameras and the best 3,000 sparse points, of which the 250 seen over the longest stretch of the clip are kept and drawn (with the first and last frame that saw each) come back and are moved into this tool's frame
   (`src/engine/lib/camera-track.ts`; the frame is a mirror of right-handed, see the header of `colmap.ts`):
   - **up** comes from the cameras' right axes (people hold cameras upright), as for Splat from Video;
   - **the floor** is a RANSAC plane through the points (seeded, so the same clip gives the same floor) among planes within 25 degrees of level,
     with the cameras clearly above it, that has far more points than a random level plane would. It is made level, put at y = 0 and its normal
     becomes up. When no plane qualifies the floor is put under the lowest points and the panel says "no floor found: set Floor height by eye";
   - **size**: the camera is 1.5 units above the floor (nothing in a clip says better).
   The result is stored with the project as one small JSON (a few hundred kB). Adjust and Show track points are applied when the camera is asked
   for, so they never need a new track; changing Every 2nd frame, Max side, Matching or the range does (the node says "stale" and never restarts by
   itself).

## Blender

**Save for Blender** writes a glTF 2.0 binary (`.glb`, hand-written writer in `src/engine/lib/camera-track-gltf.ts`, no dependency) with:

- **Tracked camera**: a perspective camera (vertical field of view, aspect ratio of the clip) with animated translation and rotation, one LINEAR
  key per tracked frame at its clip time in seconds (a clip tracked from 3 s on has its first key at 3 s, so it stays in step with the whole clip);
- **Tracked points**: a mesh of points (Blender shows them as vertices);
- **Floor origin**: an empty at the origin of the floor;
- `extras` (on the file and on the scene): the clip's **fps**, the frame size, the file name, the frames tracked and asked for, the lens shift and
  distortion that glTF cannot hold, and the Adjust values used.

In Blender:

1. Set the scene **frame rate to the clip's fps first** (Output properties > Frame Rate; the fps is in the toast after saving, and in the file's
   extras). The animation is stored in seconds; Blender turns seconds into frames with the frame rate it has at the moment of importing.
2. File > Import > glTF 2.0 and pick the `.glb`.
3. Select the camera, make it the scene camera (View > Cameras > Set Active Object as Camera), set the render resolution to the clip's size, and
   in the camera's properties > Background Images add the footage (Source: Movie, with "Frame offset" 0).
4. Add objects on the floor (the plane through the origin of the empty "Floor origin"). The unit is the same as in this tool: the camera about
   1.5 units above the floor unless you changed Scale.

The tool's frame is the **mirror** of right-handed (a camera looks along +z, and right x up = forward), glTF is right-handed with y up and a
camera looking down its own -Z. The file is the same scene with z negated for every point and every direction, and the camera axes
X = right, Y = up, Z = -forward in that frame, so the rotation stays a proper one.
`camera-track-gltf.test.ts` proves it by projecting the points through the exported glTF camera (glTF 2.0's own rules) and through the original
COLMAP camera at several keyframes: the pixels agree within 0.5 px (0.3 px worst, from the float32 storage of near points), for the arc of cameras COLMAP
4.2.1 really solved (`colmap-fixture.ts`) and for a synthetic orbit, with and without Adjust. A test that leaves the mirror out gets tens of pixels wrong.

## What was verified, and what was not

Verified (tests, see "Tests"):
- The maths: floor, size, up, adjust, interpolation across gaps and every 2nd frame, the dots against COLMAP's own projection (< 0.5 px), the Camera
  output through the engine's own projection (< 0.05 px), the .glb against COLMAP (< 0.5 px).
- The desktop service with fake programs (order of steps, arguments, progress, failures, cancel, disk, bad frames), the client, the node process, the
  one-step set-up (one undo step, real wires only), the buttons.
- **A real COLMAP run on a synthetic clip with known cameras** (48 frames of a ray-traced room, 480 x 360, a 5 m walk, fov 55 degrees; opt-in test
  `camera-track-e2e.test.ts`, through the real client and the real desktop service). Measured: 48 of 48 frames placed, reprojection error 0.23 px,
  camera positions within 0.009 % of the path length (RMS; 0.019 % worst, about 1 mm over 5 m), camera directions within 0.04 degrees (0.05 worst), field of view
  54.99 against 55, floor found (a third of the points), camera height over the found floor 1.495 against a true 1.5 (spread 0.022 against the true
  0.021 of the walking bounce), sparse points a median 9 mm (90th percentile 37 mm) from the true surfaces. 92 s on 4 CPU threads.
  This was **COLMAP 3.9.1** (the Ubuntu package, CPU only) behind a thin stand-in that renames the 4.2.1 option names the add-on uses to the 3.9.1 ones.
  The program, the file formats and the solving are real; the exact 4.2.1 command line and the CUDA build were not run here.

Not verified: real handheld footage (the clip was clean, sharp and rendered), real Blender (none was available: the file follows the glTF 2.0 rules and
is checked by projection, not by opening it), the Electron app itself (the browser screenshots replace the COLMAP step with what the real COLMAP solved
for the same frames), Windows and Mac, rolling shutter, zoom lenses, long clips (the 600 frame warning is a rule of thumb).

## Files

`src/engine/nodes/transform/track-camera.node.ts` (node), `src/engine/lib/camera-track.ts` (solve record, floor, adjust, projection),
`camera-track-dots.ts`, `camera-track-gltf.ts` (writer), `track-setup.ts` (the one-step set-up), `src/io/camera-track.ts` (client),
`desktop/addons/camera-track.mjs` (service; wired in `desktop/main.mjs` under `/__rsmps/camera-track`), `src/ui/inspector/TrackCameraPanel.tsx`,
`src/ui/store/cameraTrack.ts`.

Tests: `src/engine/lib/camera-track.test.ts`, `camera-track-gltf.test.ts`, `track-setup.test.ts`, `src/engine/nodes/transform/track-camera.test.ts`,
`desktop/addons/camera-track.test.mjs`, `src/ui/store/cameraTrack.test.ts`. Opt-in end to end:
`RSMPS_CAMERA_TRACK_E2E=1 RSMPS_COLMAP=/path/to/colmap npx vitest run src/engine/lib/camera-track-e2e.test.ts` (`RSMPS_E2E_FRAMES`, `RSMPS_E2E_OUT`
to keep the frames and the solved record); the synthetic clip is `camera-track-synth.ts`.
