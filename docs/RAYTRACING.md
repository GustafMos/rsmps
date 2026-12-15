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
3. Wait: the node line reads "Raytraced · sharpening 12 of 64", then "Raytraced · done · 64 passes · 38 ms each · 256 px tiles".
4. Pick **Raytrace quality** (Quick 16 passes, Good 64, Best 256) if you want it cleaner or faster. Export always draws every pass.

The last line is also the speed report: passes, measured milliseconds per pass, and the tile size the card settled on. If you send a
bug or a speed question, paste that line.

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
  output into Depth Convert and Lens Blur, which works the same on a traced picture.
- Part scale must be uniform; no wireframe or Deform per part.

## How it is built (steps)

1. Step 1 (beta 23): the tick, sun, sky and bounce light. A WGSL compute path tracer with our own BVH, built on the CPU per mesh and cached.
2. Step 2 (beta 25/26): full materials, glass, Soft, maps, Rim, Ground shadow and catchers, Sky table of bright parts, Toon/Matcap stand-ins.
3. Step 3 (beta 27): smoke, fire and liquid traced; light through glass counted once.
4. Step 4: layer 2 hook, speed line on the node. Real-card tuning (tile size, refit for per-frame meshes, GPU BVH build) waits for numbers
   from a real GPU.

Mechanics: one sample per pixel per pass, dispatched tile by tile (start 256 px; halves over 30 ms, doubles under 8 ms) so a slow card
never gets one long dispatch. Random numbers are hash(pixel, pass, seed), so the sum buffer is bit-identical however passes and tiles were
split (ENGINE rule 9). A preview ask works about 100 ms and returns `ctx.provisional`; the finished picture is an ordinary cached result.
Then an à-trous denoise guided by normal, depth and albedo (no model weights), weaker with more passes, off from 256.

## The layer 2 hook

Only two WGSL functions touch the BVH: `rtNearest(o, d, tmax, cull)` (nearest hit) and `rtShadow(o, d, tmax)` (how much light arrives,
any-hit). Both live in one text, `RT_BACKENDS[RT_BACKEND]` in `rt-wgsl.ts`; the rest of the kernel reads a hit's triangle only in
`rtSurface`, from the indices the hit returns. `RtBackend` (`rt-layout.ts`) names the backends; only `'compute'` exists. A hardware
ray-query backend adds a value and a text that defines the same two functions, then switches `RT_BACKEND`. `rt-wgsl.test.ts` guards that
nothing else reads `nodes`.
