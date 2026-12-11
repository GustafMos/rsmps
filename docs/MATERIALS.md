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
