# Materials (Set Material + Simulate Materials)

The solver is in `src/engine/lib/mpm/` (MLS-MPM on the graphics card, nothing read back while playing). Set Material marks points,
Simulate Materials runs them. This page lists the fixed numbers other code relies on.

## Material ids (fixed forever; new ones are only ever added)

| id | material | `mat` = (id, a, b, 0) |
|----|----------|------------------------|
| 0 | Liquid | a Splashiness, b Thickness |
| 1 | Sand   | a Pile steepness, b Clumping |
| 2 | Snow   | a Hardness |
| 3 | Jelly  | a Stiffness, b Wobble |
| 4 | Metal  | a Stiffness, b Give. Von Mises plasticity in Hencky strain: past the yield it bends for good and does not spring back. Density about 3 |
| 5 | Foam   | a Stiffness, b Stickiness. Soft elastic plus viscosity; the stretch relaxes slowly (a Maxwell solid), so it holds a heap, then slumps. Density about 0.2 |

All values 0..1 as the user set them. `MAT_DEFAULT_AB` in `spec.ts` is what a particle gets when it changes into a material (sand turns
into loose dry sand, `a` = 0.2, so a crumble spreads).

Metal is the stiffest material per volume. Very stiff metal on a fine grid needs more than 64 substeps a frame; the solver then softens
it (`MpmTiming.softened`). Draft detail keeps it stiffer.

## Materials that change (`matTo`)

Set Material writes a second points attribute `matTo` (size 4) on every point, only when "Changes into" is not Nothing:

`matTo = (toId, rule + 4 x recolour, threshold, spread)`

| rule | when | threshold (physical, `changeThreshold` in `spec.ts`) |
|------|------|-------------------|
| 0 | After a while: sim time since the start | seconds, as typed |
| 1 | When moving fast: particle speed | 0.4 .. 12.4 world units per second for the 0..1 slider |
| 2 | When stretched: largest singular value of the trial F, minus 1 | 0.1 .. 1.6 |
| 3 | When hit hard: speed shed in knocks, plus 10 x plastic strain | 0.5 .. 9.5 |

- A point fires when its value passes `threshold x (1 + spread x (2 hash(i) - 1))`, so a spread of 0 changes everything at once and 1
  changes points one by one over a long time. `hash` is a fixed hash of the particle index: runs are deterministic.
- Hit hard counts only steps that slow a moving particle by more than 1.5 g, and adds the speed lost. A bouncing object keeps adding up
  (it crumbles sooner on later bounces). Resting and slow wobbling count for nothing.
- Stretch uses the F before the return mapping, so it works on Jelly and Foam. Snow, sand and metal shed their stretch as plastic flow,
  so a pull does not trip it (a dent does trip Hit hard through the plastic strain).
- A change happens once, no chains: after it `matTo` is reset to -1.
- On a change: new type with its default sliders, F back to rest (a liquid keeps its volume, J), stress zero, damage reset, velocity
  kept. Bit 2 of the rule (the +4) says "take the new material's colour": Set Material sets it when Color the points is on.
- The time step counts the materials points can change into (`materialsPresent` with `matTo`).

## Where it lives in the shader

Everything is in the g2p kernel (`wgsl.ts`, "material change"): still 3 dispatches per substep. Extra per-particle state: `mt` buffer
(matTo, rewritten on change) and the colour buffer (rewritten on a recolour), both kept in checkpoints; `md[2i+1].zw` = hit sum and
plastic strain. Limits: one change per particle, no chains, stretch on plastic materials does not fire.

## Turn into (3D Object, Do more)

Six buttons in `src/engine/lib/materials-setup.ts`: Sand, Liquid, Snow, Jelly set the material and switch Changes into off. Crumbles =
firm Jelly, Changes into Sand when hit hard (the object keeps its shape until it lands). Melts = Snow, Changes into Liquid after 1.5 s.

## Showing the liquid (Liquid Surface, split outputs)

Simulate Materials has two extra outputs, `liquid` ("Liquid only") and `solids` ("Everything else"), shown when the Advanced setting `splitOutputs` is on or a wire leaves them. They are the same GPU textures as `points`, written by the EXPORT kernel (one extra small pass per wired output, none when unwired). Each point's kind is read from the live material state `md` (a particle can change material), and a point of the other kind gets size 0 and alpha 0. Draw Points and Liquid Surface skip size 0 points. From the cache the same split is made (on the card, no readback) from one stored byte per point per frame (the `m` chunks next to the `c` ones; 13 bytes a point a frame in all). A cache made before that was added has no material bytes: it still plays, its two split outputs stay empty until you cache again.

Liquid Surface (`points`) feeds `renderLiquid` straight from the points texture (`LiquidDraw.points`, a compute pass fills the particle buffer; nothing is read back except the 24 byte bounds that frame the picture). Droplet radius = biggest point size / 1.2 x Droplet size.

## Things in the way (colliders, Simulate Materials)

3D Objects / 3D Models wired into the `things` socket (a lazy multi input, hidden until it has a wire; the inspector's tick list `SimThings` makes the wires, see `lib/materials-things.ts`) act as solid objects. Up to 8 parts (`MAX_THINGS`), the rest are counted and left out. Code: `lib/mpm/things.ts` (processor side), `GRID_THINGS` / `G2P_THINGS` in `wgsl.ts`, `MpmSolver.makeThings`.

- **Field**: each part's mesh gets a signed distance field in its own space (`buildSdf`, cached by mesh content `meshKey` and voxel size): voxel about half a grid cell, 16 to 56 voxels along the long side, exact distance within 3 voxels of a triangle, plus or minus 4 voxels beyond. The sign comes from counting x-ray crossings of a watertight mesh. An open mesh (not watertight: a cup, a plane) has no inside; the shader gives it a half thickness of 0.75 cells (1.5 in all). All parts' fields sit side by side in one r32float 3D texture (counted allocator), read with `textureLoad` and a hand-made trilinear blend (8 reads, which also gives the gradient).
- **In the step**: no extra dispatch. The GRID pass, for every node that holds material and is within 0.5 cells of a surface, takes the node into the object's space, and removes the velocity INTO the surface relative to the object's own velocity there (`Push strength` scales that), then lets go of the sliding along it by `Grip`. The g2p pass adds 1 to a step counter at its first particle and the next grid pass reads it, so every substep reads its own record (world-to-local 3x4, velocity 3x4, size, enabled; 7 vec4 per object, `RECORD_V4` per substep). With nothing wired the pipelines are the old ones, byte for byte.
- **Motion**: the node records every frame's object matrices in `ThingFrames` (`run.recordThings`); `writeRecords` blends frame f-1 and f (position, turn and size, slerp) per substep and writes the records before each submit. A frame recorded again with other numbers drops the checkpoints from it on and the run steps again (the run is kept); a changed structural signature of the wire (`run.thingsSig`) forgets everything recorded. A jump pulls every unrecorded frame once; nothing moves = one set holds for every frame (`inputVaries`). Only a change of the MESHES (or of Grip / Push) builds a new run. The cache pulls each frame as it runs.
- Limits: the object's size is taken as the cube root of its volume (no shear); an object thinner than 1.5 cells is as thick as that; a very fast thing (more than 0.8 cells a substep) can tunnel; material that starts inside a closed object sticks to it.

## Sparse grid (bigger worlds)

The grid is no longer dense over the particles' box. The box ("virtual domain") may be up to 1024 cells along an axis (and 8M blocks) at the cell size the spacing asks for, and only the blocks of 4 x 4 x 4 cells that material touches cost anything. The dense grid (128 per axis, 2.2M cells) stays as a fallback: `new MpmSolver(..., { dense: true })`, and `resolveGrid(spec, bounds, { dense: true })` for its caps. No setting: Detail still picks the cell from the point spacing.

- **Block table**: one u32 per block of the box, `(epoch << 17) | (slot + 1)`; the first 8 words of the same buffer are control words (active block count = x of the indirect dispatch, 1, 1, epoch, blocks that did not fit, peak). An entry from an older epoch is stale, so the table is never cleared per substep, only when the 15 bit epoch wraps (every 32767 substeps, one `clearBuffer`).
- **Per substep, 4 dispatches** (dense: 3): mark (every particle gives the blocks of its 3 x 3 x 3 stencil a slot from an atomic counter, once per block via compare-and-swap; the block is added to the active list), p2g (fixed-point atomics into pool cells), grid (`dispatchWorkgroupsIndirect` over the active list, one workgroup per block of 64 cells; it zeroes what it read), g2p (reads through the table; its first particle zeroes the count and moves the epoch on, so there is no clear pass).
- **Determinism**: slots are handed out in whatever order the threads arrive, but a cell's maths uses only the cell (its position comes from the block's coordinates, never from the slot), the p2g sums are integer atomics (order independent) and g2p adds the 27 nodes in a fixed order. The result is byte-identical between runs, and byte-identical to the dense grid (test).
- **Pool**: `min(blocks in the box, 8 x particles, 40 000, what a storage buffer binding holds)`. It cannot overflow while the box fits it; with a bigger box a block that does not fit is skipped (its nodes count as empty) and counted (`solver.activity().overflow`). Memory is 4 KB per pool block.
- **Submit budget** counts `solver.workCells` (about 4 x the blocks the start state touches, at most the pool) instead of the box.
- Colliders and the floor / walls are per cell in the grid kernel, so they work unchanged. Storage buffers per shader stay at 8 or fewer (the phone default): that is why the control words live in the block table buffer.

## Resting particles ("Rest when still", advanced, off by default)

Sparse grid only (`MpmSpec.rest`, the node's `rest` setting; the library default and the node default are off, so every run is byte for byte what it was). A pile that has settled keeps being calculated even though nothing moves. With the setting on, a block of 4 x 4 x 4 cells whose particles have all been "still" for a quarter of a second (`REST_SECONDS`, in simulated time) goes to sleep, and costs almost nothing until something comes near. Code: `MARK_REST` and the `rest` variants of p2g / grid / g2p / export in `lib/mpm/wgsl.ts` (`SPARSE_REST`), `MpmSolver.rest`, `sleepers()`; tests in `lib/mpm/sleep.test.ts`.

- **Per particle**: `md[2i].w` (the unused last slot of the material record) is -1 while it sleeps; an awake particle keeps a small count there of how restless it has been (+2 a substep above the still speed, -1 below; 4 or more = restless, so one jump of a grain is not a movement). A sleeper has velocity 0 and C = 0, keeps F and its stress, and `cf[6i].x` holds the substep it fell asleep at (its age is made up when it wakes, and the velocity output adds it on the way out, so Draw Points sees it keep counting). A change of material by age is checked every substep on a sleeper and fires on time (it wakes alone, the change itself wakes its block).
- **Per block of the box**: one word, the stamp = the last substep with something restless in the block. Restless = a particle above the still speed (`restSpeeds`: 0.03 x sqrt(gravity x cell) for solids, half that for liquid, so a puddle never freezes mid flow, and the same maths scales with the size of the scene), a change of material, a broken particle, or a thing close to a sleeper (p2g, the thing's box grown by 4 cells). A restless particle also stamps the neighbour blocks it is at the edge of, so moving material wakes a sleeping block before it touches it. A block is calm when its stamp is `restSubsteps` (a quarter of a second) old.
- **The mark pass decides** (it is the only pass that reads stamps, nobody writes one while it runs, so every particle of a block sees the same answer): a calm block's awake particles go to sleep, a block that is not calm any more wakes all its sleepers together, in the same substep.
- **The awake material next to sleepers** still feels them: a sleeper whose stencil touches a block that awake material lists this substep adds its mass (grid channel 7; the awake mass stays alone in channel 3) and its frozen stress impulse. A node that is mostly sleeper mass is held still, fading in as the awake share drops under a half, so the sleeping pile is a wall. (First tries without the mass and the stress made the awake side sink into the pile; a sleeper must only read blocks listed in the CURRENT epoch, `blockSlotLive`: an old table entry is a slot that now belongs to another block.) Sleepers far from awake material do no p2g at all and cost no grid cells (their blocks are not listed).
- **Control words**: bt[7] is the global substep counter (g2p adds one at its first particle), bt[6] the same plus one (mark adds one); each is read only by passes that do not write it. The things' records are indexed by `bt[7] - rest.y` (the step the submit started at), so the resting variants have no separate counter.
- **Checkpoints** keep the block stamps (`MpmSnapshot.bs`, 4 bytes a block of the box; `snapshotExtraBytes` counts it in the checkpoint budget). Scrub = play, two runs and a restored checkpoint give the same bytes (tests).
- **Not done**: a fully asleep frame still dispatches the particle passes (a thread that finds its particle asleep returns at once), so it is not free, but it is 5 to 20 times cheaper (below); the dense grid ignores the setting; a box of more blocks than a storage binding allows (4 bytes a block) quietly runs without it.
- **Measured** on the software GPU (lavapipe; ms per frame, `BENCH_RUN=1 npx vitest run src/engine/lib/mpm/sleep.test.ts -t benchmark`; the machine is noisy, +-20%): a big pile that has settled, frames 60 to 120: 204 off, 41 on (5x; 200 vs 10 ms once all of it sleeps, 20x). "Sand and water" sized scene, frames 60 to 120: 174 off, 179 on, and "Ball through sand" sized: 201 off, 215 on (no gain: the water never sleeps, the splashed sand and the sand the ball is plowing stay awake, and the sleepers at the edge of the awake part still add mass and stress). The demo while moving: not slower (1340 off, 1180 then 780 on as the sand falls asleep). With the setting on and nothing asleep yet the passes cost about 5 to 15 percent more. So it pays when most of a picture is a settled pile and costs a little when not: hence off by default.

## Catching up in pieces (live use)

A live run that is far behind the frame asked for (Play pressed while Fill cache is behind, a scrub ahead, a project opened mid-timeline, a loop on a phone) never steps all the frames in one evaluation. `MpmRun.frame(f, maxWork)` steps at most `maxWork` (`liveWork.budget`, `LIVE_WORK_BUDGET` = 11.5 million, about 120 ms; the units of `SUBMIT_BUDGET`: (points + active cells) x substeps; at least one frame) and returns the frame reached; `run.nextReach(f, maxWork)` says which, so the node pulls the Things in the way only up to it. The node then calls `ctx.provisional("Catching up · frame k of N")` and returns that finished frame (never a half step). The engine holds a provisional result under a key nothing asks for again (so neither it nor anything downstream is served from the cache) and reports it in `EvalResult.provisional` (node id to note). The Player shows the picture, does not store it in the frame cache, publishes the note (`PlayerState.notes`, shown in front of the node's summary line) and renders the same frame again after `PROVISIONAL_REST_MS`; Fill cache skips a provisional frame and asks again. Export, Making a file and Cache simulation (quality `final`, or the cache job) step all the way, paced as before. Frame N has the same bytes however it was reached (`lib/mpm/catch-up.test.ts`, `simulate-materials-catch-up.test.ts`, `io/catch-up-player.test.ts`).

## Raytraced 3D Scene (what each material looks like)

The whole feature (how to use it, what is traced, known limits, how it is built): [RAYTRACING.md](RAYTRACING.md).

Ticking Raytraced on a 3D Scene (Lighting, on a computer) draws the wired models with real light: a soft sun shadow, light bouncing between things (a red box
reddens the floor beside it), true reflections, glowing things that really light their neighbours, and a wired Sky that lights and is mirrored (a Sky with a bright sun or lamp sharpens much sooner: its bright parts are aimed at directly). The normal
picture shows first and the traced one sharpens over a few seconds (Raytrace quality: Quick 16 passes, Good 64, Best 256; High quality render uses Best).

| Material | Looks like when Raytraced |
|---|---|
| Lambert, Clay, picture-only, a model file's own material | Matte. Colour = base colour x its picture x vertex colours x tint, as in the normal picture. |
| Plastic / Metal (pbr) | Shiny with a soft highlight and real reflections of the other models and the Sky. Roughness blurs them, Metal tints them with the colour. |
| Emissive, and any material with Emission | Glows and lights what is near it (a real light, not only a bright colour). Its colour is read like the other colours of the Material. |
| Soft | Matte that lets light through: Softness sets how much (up to half), tinted by the Glow-through colour. A thin Soft part with the sun behind it glows on the camera side. Softness 0 is plain matte. |
| Glass | Real glass: things behind it bend (Refraction sets how much: 0 = none, the default 0.12 = like glass, never more than like diamond), it mirrors at the edges, its colour is applied once on the way in and tints the shadow it casts. A rough glass blurs. A light path crosses at most 8 glass surfaces. |
| Shading flat / unlit (3D Object) | Flat faces / shows its own colour and takes no light. |
| Cut-out (alpha cut-off) and two-sided | Honoured per material, as in the normal picture. A cut-out hole lets the light and the view through. |
| Colour map | Used, on the model's UVs, or projected from the three axes when it has none or the Material says so. At most 16 pictures per scene, each sampled at 1024 px. |
| Normal, roughness and emission maps, Rim | Drawn like the normal picture, with the Material's Texture scale and offset (a model with UVs reads them; without UVs the Material's Triplanar decides, else the picture is projected from the front). Rim only shows on the first thing the camera sees and lights nothing else. |
| 3D Object "Catch light and shadows", and Ground shadow | Traced as an invisible floor that shows only the shadow on it (soft, real, from the sun and the Sky), also over a photo; nothing else of it is drawn. Ground shadow strength is honoured; Ground "Shadow softness" is not (hidden while Raytraced: the sun size under Lighting sets it). A catcher is not seen through glass or in mirrors. |
| Toon, Matcap | Drawn on top the normal way (their own look, no raytraced shadow on themselves). In the traced scene each has a plain matte twin the camera does not see, so it casts a real shadow and shows, matte, in mirrors. Hidden behind traced things as it should be. |
| Hologram, Wire | Drawn on top the normal way, see-through: not in the traced scene, so they cast no shadow and take none. |
| Smoke and fire | Traced (the 4 biggest boxes, `rtTracedGases`): smoke casts a soft shadow on the scene and on a Ground shadow floor, is lit by the sun, the Sky and the fire, and smoke and flames show in mirrors and behind glass. A fire with "Lights the scene" on lights the traced scene around it (and the smoke); with it off it lights nothing. A fifth and further box is marched over the picture as before and casts no shadow. |
| Liquid (Liquid 3D) | Traced as a real surface (`rt-liquid.ts`: the particles become a smooth mesh once per frame, placed by the liquid's move only). Look mapping, colours are the look's sRGB turned linear: **clear looks** (`minOpacity` <= 0.8, i.e. Water) are glass with index 1.33, roughness 0.02 and absorbing (`RT_MATF_ABSORB`): the tint on entering is `mix(white, color, minOpacity)` and the absorption per scene unit is `-ln(clamp(deep, 0.02, 0.98)) x density x 0.5`, so the liquid gets deeper in colour where it is thick and casts a tinted shadow; **thick looks** (Honey, Slime, Milk, Lava) are a glossy opaque surface: base `mix(color, deep, 0.5)`, roughness `clamp(sqrt(2 / (gloss + 2)), 0.05, 0.6)`, metal 0, and a look with `glow` > 0 (Lava) also emits `color x glow x 2` and lights its neighbours. `reflect` and `glint` are not used (the real Sky and sun do that). A liquid with no particles is skipped. |
| Fog | Marched over the traced picture the normal way, hidden behind traced things (the Depth output holds the nearer of both); not seen in mirrors or behind glass. |

Stays the normal picture, with a line on the node saying why: Cel shading, cameras other
than perspective and orthographic, more than 2,000,000 triangles, a picture above 4K, a model whose shape is too uneven, a scene with more than 16 pictures.
On a phone the tick is not offered and the normal picture is drawn with the line "Raytraced pictures are made on a computer."

Known limits: the traced liquid is built from the particles, so it is a little smoother or lumpier than the normal picture's; no foam; milk and slime are not see-through; very fine spray can vanish; the colour of a shadow through two different liquids is the last one met; Toon, Matcap, Hologram, Wire and fog take no raytraced shadows on themselves, Hologram and Wire cast none; smoke and fire boxes that overlap are lit one after the other (not mixed), a fifth box casts no shadow, smoke and fire are not in the Depth output, and Toon, Matcap, Hologram and Wire objects are drawn over smoke that is in front of them and get no fire light; a scene whose only parts are smoke, fire, fog, Hologram or Wire is drawn the normal way with no note; a light path that crosses more than 28 see-through layers (cut-out leaves, catchers, alpha) ends dark without reaching the Sky; Ground "Shadow softness" has no effect and a catcher is not seen through glass or in mirrors; no light patterns focused by glass (a glass ball makes no bright spot on the floor); a light path crosses at most 8 glass surfaces; pictures on models are sampled at 1024 px; a very large floor under small things can lose the thin dark line where they touch
(the ray offset is a ten-thousandth of the scene size); vertex colours are kept in 8 bits; the sun seen in a mirror is never smaller than a quarter of a degree
(so shiny things show a highlight at Shadow softness 0) and very bright reflected light is limited to avoid single bright dots.
