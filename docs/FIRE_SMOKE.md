# Fire, Smoke & Explosions (Smoke & Fire 3D, Explosion 3D)

Smoke & Fire 3D and Explosion 3D are two nodes in the **Fire, Smoke & Water** family (`category: 'elements'`) that draw real-time 3D fire, smoke, steam and explosions.
(Depth Smoke and Depth Fire & Smoke, below, work from a depth picture instead.) Both run the same 3D gas simulation on the GPU (`src/engine/lib/gas/`) and are drawn through the node's **Camera** with the same camera maths as
3D Object and Liquid 3D, so they line up with 3D Objects in a Stack. Wires are the only connections: a node knows only its own settings and what
is wired into it.

## For users

### Depth Smoke (`smoke-from-depth`)
Whatever a depth picture sees turns into 3D smoke, live, with a face kept readable.
1. Add it. A smoking head shows at once.
2. For your own picture, right-click your camera or video, **Set up in one step**, **Turn into smoke**. Or wire Live Depth into **Depth** yourself.
3. Press play and move **Farthest** up until only you are left. **Turn** (or Orbit view) walks around the smoke.
4. **Wind**, **Wind direction** and **Light direction** shape it. **Add a light** puts a lamp you can drag on the picture.

### Depth Fire & Smoke (`depth-fire-smoke`)
A heavy gas round whatever a depth picture sees: it slides off, spreads over a floor, gets thrown by a moving hand and can burn.
1. Add it. A smoking head shows at once, burning a little at the edges.
2. For your own picture, right-click your camera or video, **Set up in one step**, **Turn into fire and smoke**. Or wire Live Depth into **Depth**.
   The template **Burning portrait** is the same, ready made. On a Depth Smoke you already have, **Set it on fire** (in Do more) adds this node
   beside it with the same wires.
3. Press play and move **Farthest** up until only you are left.
4. **Fire** 0 is smoke only, 1 is all alight. **Rise** under 0 makes the smoke heavy, over 0 lets it float up.
5. **Light direction** 180 lights you from behind. Or wire Light nodes into **Lights** (or press **Add a light**) and drag them on the picture.
6. It is heavy work for a graphics card. On a phone leave **Quality** on Automatic.

### A depth camera
A depth camera's picture can be wired into **Depth** if it reaches RSMPS as a picture, with white = near. If yours shows near things as black,
put a **Depth Stabilizer** in between and set **Near is** to Black. It also fills the black holes and calms flicker. Reading a depth camera
directly from RSMPS is not built and has not been tested.

### Smoke & Fire 3D (`smoke-fire-3d`)
1. Add it. A small campfire burns on the floor (y = -1, where a default 3D Object stands) with smoke rising from it. Nothing needs wiring.
2. Pick a **Look**: Campfire, Torch, Smoke column, Steam, Chimney smoke, or Custom (then set Flame and Smoke yourself).
3. **Size** makes it bigger, **Amount** makes it fiercer. **Wind** and **Wind direction** blow it sideways (0 = right, 90 = away from the camera).
   **Source X / Z** move where it burns.
4. Wire a **Camera** to see it from another angle. To layer it with 3D Objects put them in a Stack and give them the same Camera.
5. **Quality**: Phone-friendly (40 cells across) is the default; Normal (64) and High (96) are finer and slower.
6. Advanced settings: Rise, Swirl, Cool-down (short or tall flame), Smoke darkness, Flame color (natural, blue, green, purple), Box height,
   Already burning at start, lighting, and a switch **Hide behind objects** that shows a socket: wire the **Depth** of a 3D Object (made with the
   same Camera) into it and objects in front cover the smoke.

### Explosion 3D (`explosion-3d`)
1. Add it. Half a second in, a fireball goes off above the floor, rises and turns into a rolling smoke cloud that fades. Before that it is empty.
2. **Look**: Fireball, Smoky blast, Dust burst, Custom. **Go off at** is the second it explodes (with Loop on it goes off again every loop). With Loop on, **Loop seam** (Advanced, under Quality) is Blend by default: a fire flows back into how the loop began, and leftover smoke of an explosion fades out. Start over jumps straight back.
   **Size**, **Power**, **Position X/Y/Z**.
3. Advanced settings: Smoke linger, Rise, Swirl, Flash brightness, Sparks (hot specks that fly out and fall; drawn into the same image), and the
   Depth switch as above.

### Heavy scenes: Cache simulation
Both nodes show a **Cache simulation** button in the panel (Process mode). It calculates every frame of the project once and stores them; set
**Simulation** to **Use cache** for smooth playback and scrubbing. The **camera can still move**, because the cached thing is the 3D volume of
each frame, not the picture. If you change the fire or explosion afterwards the cache is out of date and the node shows the live simulation
again until you press the button again (changing only the camera, the light or the smoke colors does not make it stale).
The cache stores 2 bytes per cell per frame (8-bit smoke density, 8-bit heat) in the project's hidden asset store, like a bake, in pieces of
about 24 MB, and refuses to start when it would take more than 640 MB (it tells you to lower Quality or shorten the project). A finished
result can also be baked to a picture sequence with the Cache / Bake node.

### Live projects cache by themselves
In a project set to **Live** (Project settings, "How you'll use this project") both nodes cache in the background without a button press: once the node feeds
something you see (an Output or the node you are viewing) and has been left alone for about a second and a half, it calculates the cache in the GPU's spare time
between frames, so playback and editing of everything else go on. Meanwhile the node does not run the heavy live simulation: it shows its last cache (even an old one)
or a striped "Caching in the background" card with a percentage; its badge says `caching 40%`. When it is ready, Simulation switches to Use cache and the fire plays from it.
While it plays on a slower graphics card it still caches, a little at a time (about twice a second); playback may skip a frame now and then until it is done.
Changing the fire starts it again after the pause; pressing Cache simulation yourself takes over. In Making-a-file and Both projects nothing starts by itself.

### Time
Frame k is the simulation stepped k times from empty (a campfire starts with about 1.25 s of burning already done). Playing forward continues
from the kept state, one step per frame; scrubbing backwards (or a Loop restart) builds again from empty. Going far ahead in Live mode takes
as many steps as frames: use the cache for that.

## For developers

| File | What |
| --- | --- |
| `lib/gas/sim.ts` | `GasSolver`: WGSL compute kernels on storage buffers (`react`, `curl`, `confine`, `diverge`, `jacobi`, `project`, `advV`, `advS1/2` MacCormack, `pack`), `GasRun` (kept state, `ensure(frame)`), `getGasRun` (LRU of 3 per device). Needs only a `GPUDevice`. |
| `lib/gas/render.ts` | `renderGas`: the field is copied to a 3D texture, one compute pass ray-marches the box (blackbody emission, noise-displaced sampling for wisps and billows, smoke self-shadow, optional Depth stop and sparks), bilinear upscale. Optional Depth output. |
| `lib/gas/looks.ts` | Looks, box and grid (`gasGeo`), node settings -> `GasSpec` / `GasLook` (`fireSpec`, `blastSpec`, ...), sparks, cache layout and (de)quantising. |
| `lib/gas/node-run.ts` | `liveField`, `cachedField`, `runGasCache` (the Process job), `gasFrame` (Loop). |
| `lib/smoke-depth/`, `nodes/elements/smoke-from-depth.node.ts` | Depth Smoke: particles from a depth picture. |
| `lib/depth-gas/`, `lib/depth-stable.ts`, `nodes/elements/depth-fire-smoke.node.ts` | Depth Fire & Smoke: a gas on 3D textures, fed by a steadied depth picture. |
| `lib/smoke-depth-setup.ts` | The one-step setups: Turn into smoke, Turn into fire and smoke, Set it on fire. |
| `nodes/elements/smoke-fire-3d.node.ts`, `explosion-3d.node.ts` | The nodes. Tests next to them and `lib/gas/gas.test.ts`. |

- **Units.** The solver works in cell units (one cell = 1, velocities in cells per second) at a reference grid of 40 cells; `looks.ts` scales lengths,
  speeds and accelerations by `q = n / 40`, so a look is the same at every Quality. Wind is converted from world units with the cell size.
- **Fields.** Per cell `S = (density, temperature, fuel, burn rate)` and `V = (velocity)`, as `vec4f` in storage buffers (`i + nx * (j + ny * k)`, y up).
  Burning turns fuel into heat and smoke and *expands* the gas (divergence target lowered where fuel burns, and the density is thinned): that
  is what throws a fireball outward. Floor solid, sides and top open.
- **Deterministic.** No atomics, ping-pong buffers, integer-hash noise, one submit per step with its own uniforms: the same settings and step count give
  bit-identical fields (tested: play vs rebuild vs a cold run). The noise in the picture uses the looped frame time, so a Loop repeats exactly.
- **Cache.** `signature` = the `GasSpec` made from the settings (render-only settings are not in it); the stored `meta.sig` also holds the frame rate.
  `cachedField` serves only a result whose `sig` and grid match the current settings, otherwise the node runs live.
- **GPU rules.** The renderer reads the field through a 3D texture, not eight buffer reads per step: an eight-tap trilinear loop on a storage
  buffer made the software (lavapipe) shader compiler in Chrome hang. Keep loops that sample the field on `textureSampleLevel`.
- **Hide behind** uses the 3D family's Depth encoding (`r` = distance along the ray, `a` = hit); the same Camera must be wired into both.

### Known limits
- Live mode at Normal or High needs a real GPU to play in real time. A software GPU does about 20 to 100 ms per step at Phone-friendly.
- The box is invisible and the smoke fades near its sides and top (2 units wide at Size 1 for fire, 3.6 for explosions); strong wind pushes the plume into that fade.
- Smoke does not cast light on other objects, and other objects do not stop the air (only the Depth switch hides smoke behind them).
