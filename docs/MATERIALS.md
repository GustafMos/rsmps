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

## Catching up in pieces (live use)

A live run that is far behind the frame asked for (Play pressed while Fill cache is behind, a scrub ahead, a project opened mid-timeline, a loop on a phone) never steps all the frames in one evaluation. `MpmRun.frame(f, maxWork)` steps at most `maxWork` (`liveWork.budget`, `LIVE_WORK_BUDGET` = 11.5 million, about 120 ms; the units of `SUBMIT_BUDGET`: (points + active cells) x substeps; at least one frame) and returns the frame reached; `run.nextReach(f, maxWork)` says which, so the node pulls the Things in the way only up to it. The node then calls `ctx.provisional("Catching up · frame k of N")` and returns that finished frame (never a half step). The engine holds a provisional result under a key nothing asks for again (so neither it nor anything downstream is served from the cache) and reports it in `EvalResult.provisional` (node id to note). The Player shows the picture, does not store it in the frame cache, publishes the note (`PlayerState.notes`, shown in front of the node's summary line) and renders the same frame again after `PROVISIONAL_REST_MS`; Fill cache skips a provisional frame and asks again. Export, Making a file and Cache simulation (quality `final`, or the cache job) step all the way, paced as before. Frame N has the same bytes however it was reached (`lib/mpm/catch-up.test.ts`, `simulate-materials-catch-up.test.ts`, `io/catch-up-player.test.ts`).
