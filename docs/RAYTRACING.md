# Raytraced 3D Scene

For users first, then contributors. Code: `src/engine/lib/raytrace/`, the tick and its settings in
`src/engine/nodes/generate/scene-3d.node.ts`, the branch in `renderModelPartsFull` (`src/engine/lib/model-render.ts`).
What each Material looks like when traced: [MATERIALS.md](MATERIALS.md). Engine contract: [ENGINE.md](ENGINE.md) (`ctx.provisional`, `ctx.note`).

## What it does

Ticking **Raytraced** on a 3D Scene (Lighting group, on a computer) draws the wired models with real light: a soft sun shadow, light
bouncing between things (a red box reddens the floor beside it), true reflections and bending glass, glowing things that light their
neighbours, a wired Sky that lights and is mirrored, smoke, fire and water that take part in the light. The normal picture shows at once;
the traced one replaces it within about a second and keeps sharpening. Nothing else changes: it is a tick on the 3D Scene, not a node, and
it affects only the models wired into that 3D Scene.

## How to use it (4 steps)

1. Wire your models (and a floor) into a 3D Scene.
2. Open Lighting and tick **Raytraced**.
3. Wait: the node line reads "Raytraced · 12 of 16", then "Raytraced · done · 16 samples · 38 ms each · 256 px tiles".
   While you orbit the camera or drag something it reads "Raytraced · moving": a small quick picture, enlarged, that follows your hand.
4. Set **Viewport samples** (default 16) for how clean the picture gets while you work, and **Render samples** (default 256) for a final
   render or export (a High quality render raises the picture to the Render samples).

The last line is also the speed report: samples, measured milliseconds per sample, and the tile size the card settled on. If you send a
bug or a speed question, paste that line. Once it says "done" nothing more is traced until something in the picture changes.

### Viewport samples, Render samples, moving (Blender Cycles' way of working)

- `rtViewSamples` (1 to 4096, default 16): a preview (and the viewer) sharpens to this many samples, then stops. `rtRenderSamples` (default 256):
  what `ctx.quality === 'final'` (export) takes. The old Raytrace quality (`rtQuality`, Quick 16, Good 64, Best 256) stays as a hidden setting.
  A node saved before the new settings never stored them: they read 64 (what Good was) unless its `rtQuality` was Quick or Best, which still
  gives 16 or 256, so old projects look the same. (No project edition step: those ask the owner to convert, and nothing here changes a look.)
- While the picture keeps changing (a different picture asked within 400 ms of the last ask: an orbit, a gizmo drag, an animated camera) the
  tracer draws ONE sample at a quarter of the pixels per axis (`RT_MOVE_SCALE`), denoised and enlarged to full size, as a provisional
  picture. When the same picture is asked again 200 ms later (`RT_STILL_MS`) it sharpens at full size from the first sample. Playback
  traces nothing (as before). The detection is per card inside `rt-render.ts`: no global state, nothing wired.
- A camera move re-uses everything but the trace: the packed scene, BVHs and uploaded buffers are found by `sceneKey` (the parts and the ground,
  not the camera), the Sky's table is per Sky picture, the kernel is built once. `rtStats` (exported) counts packs, uploads, scene reuse, passes
  and milliseconds per phase; the tests read it.
- An ask never runs past its 100 ms by a whole pass any more: `tracePasses` can stop between two groups of tiles (`stop`) and the next ask
  resumes there (`resume`); the resolve shader counts the extra sample only for the pixels already traced. A scene whose one pass takes
  seconds (smoke on a big picture) therefore answers in about a group of tiles, and the final bytes for a sample count do not change.

## What is traced

Triangle models (instanced, posed, deformed meshes, files), all Material kinds (matte, PBR, emissive, glass, Soft, maps, Rim), the Sky,
the sun (its size is Shadow softness), Ground shadow and "Catch light and shadows" floors, fire lights, smoke and fire (the 4 biggest
boxes), Liquid (meshed from the particles; water as glass, honey, slime, milk and lava as glossy surfaces). Toon, Matcap, Hologram, Wire
and fog are drawn the normal way on top of the traced picture.

## When you get the normal picture instead

A phone (it says so), a Cel shading scene, pictures above the pixel cap (8.3 million), scenes too big or too deep for the tracer, and a card
too slow for the smallest tile. Each shows one plain line on the node. Never a half-right picture.

## Known limits

- Toon, Matcap, Hologram, Wire and smoke take no raytraced shadows on themselves; Hologram and Wire cast none. Those four are drawn over
  smoke in front of them and get no fire light.
- A fifth smoke or fire box is drawn the old way and casts no shadow; overlapping boxes are lit one after the other, not mixed. Smoke and
  fire are not in the Depth output. A scene whose only parts are smoke, fire, fog, Hologram or Wire is drawn the normal way with no note.
- Glass: no light patterns focused by glass (no bright spot behind a glass ball); a light path crosses at most 8 glass surfaces, and a
  path through more than 28 see-through layers (cut-out leaves, catchers, alpha) ends dark.
- Ground "Shadow softness" has no effect (the sun size sets it); a catcher is not seen through glass or in mirrors; with Depth wired the
  Ground shadow's floor shows in the depth picture.
- Liquid is built from particles, so it is smoother or lumpier than the normal picture; no foam; milk and slime are not see-through; fine
  spray can vanish.
- Pictures on models are sampled at 1024 px (at most 16 pictures); a very large floor under small things can lose the thin contact shadow.
- No focus blur: the traced picture is sharp everywhere. The Camera has no focus value; depth of field is made after, with the Depth
  output into Depth Remap and Defocus, which works the same on a traced picture.
- Part scale must be uniform; no wireframe or Deform per part.

## How it is built (steps)

1. Step 1 (beta 23): the tick, sun, sky and bounce light. A WGSL compute path tracer with our own BVH, built on the CPU per mesh and cached.
2. Step 2 (beta 25/26): full materials, glass, Soft, maps, Rim, Ground shadow and catchers, Sky table of bright parts, Toon/Matcap stand-ins.
3. Step 3 (beta 27): smoke, fire and liquid traced; light through glass counted once.
4. Step 4: layer 2 hook, speed line on the node. Real-card tuning (tile size, refit for per-frame meshes, GPU BVH build) waits for numbers
   from a real GPU.

Mechanics: one sample per pixel per pass, dispatched tile by tile (start 256 px; halves over 30 ms, doubles under 8 ms) so a slow card
never gets one long dispatch. Random numbers are hash(pixel, pass, seed), so the sum buffer is bit-identical however passes and tiles were
split (ENGINE rule 9). A preview ask works about 100 ms (it may end inside a pass) and returns `ctx.provisional`; the finished picture is an ordinary cached result.
Then an à-trous denoise guided by normal, depth and albedo (no model weights), weaker with more passes, off from 256.

## The layer 2 hook

Only two WGSL functions touch the BVH: `rtNearest(o, d, tmax, cull)` (nearest hit) and `rtShadow(o, d, tmax)` (how much light arrives,
any-hit). Both live in one text, `RT_BACKENDS[RT_BACKEND]` in `rt-wgsl.ts`; the rest of the kernel reads a hit's triangle only in
`rtSurface`, from the indices the hit returns. `RtBackend` (`rt-layout.ts`) names the backends; only `'compute'` exists. A hardware
ray-query backend adds a value and a text that defines the same two functions, then switches `RT_BACKEND`. `rt-wgsl.test.ts` guards that
nothing else reads `nodes`.
