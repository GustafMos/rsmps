# Cloth and the Flag node

Real-time cloth that behaves the same every time you play, scrub or export. Three nodes use the same solver (`src/engine/lib/cloth/`): **Flag**, **Cape** and **Cloth**.

## Flag: how to use it

1. Add **Flag** (Add menu, search "flag"). A red flag on a pole waves straight away. There is nothing to wire.
2. Wire any picture or video into **Flag picture**. The picture is printed on the cloth and the flag takes the picture's shape, so nothing is stretched. A video updates on the flag every frame.
3. Turn **Wind** up or down (0 = still air, the flag hangs down along the pole) and set **Wind direction** (0 = streams to the right, 90 = away from you). **Gusts** make the wind swell and drop. **Fabric** (Silk, Cotton, Canvas, Heavy) sets how light and floppy the cloth is. **Width** sets the size; **Pole** shows or hides the pole.
4. Press **Put in a 3D Scene** (in the Flag's settings, or its right-click menu) to stand the flag next to other 3D models. The picture travels with the 3D Model wire and shows in the scene too.
5. On a phone set **Quality** to Phone (about 20 x 20 points of cloth). High looks smoothest (about 60 x 40).

The flag is simulated from frame 0 and every frame is kept, so playing, scrubbing and exporting always show the same flag. With Loop on it repeats every loop; Loop seam (Advanced, under Quality) is Blend by default, which eases the last moments into the first so there is no jump.

## Cape: how to use it

1. Add a **3D Character** (a grey mannequin appears). In its settings press **Add a cape** (or right-click it: Add a cape). A **Cape** node appears next to it, already wired, and its picture shows the caped mannequin. Press play: the cape moves.
2. Wire any picture or video into **Cape picture** to print it on the cape. Without one it is a plain red.
3. **Length** is how far down the back it hangs (1 = to the feet). **Width** is how wide it is (1 = as wide as the shoulders; wider spreads and folds at the sides). **Fabric** sets how light and floppy it is.
4. **Wind** and **Wind direction** make it flutter (0 = hanging still; 0 degrees = the wind comes from the front, so the cape streams out straight behind; the default 80 comes from the character's left side, so the cape shows beside it from the front). **Gusts** make the wind swell and drop. A little wind is on by default, so the cape moves even when the character stands still. On a phone set **Quality** to Phone.
5. If the character's 3D Model already goes into a **3D Scene**, pressing Add a cape sends it through the Cape, so the scene gets the caped character. **Put in a 3D Scene** on the Cape does the same by hand.
6. A Body Pose wired into the character makes it move; the cape follows the body every frame. By hand: turn on the 3D Character's 3D Model output and wire it into the Cape's **Character**.

How it works: the 3D Character puts its body on the 3D Model wire (`ModelPart.body`, see docs/ENGINE.md): one capsule per bone piece, the neck, the shoulders, the way the chest faces. The cape is a grid of cloth whose top row (the points between the shoulders) is pinned a little behind the upper back and follows the shoulders every frame; the cloth collides with the capsules (body, legs, arms) and the floor. It starts hanging straight down, pushed out of the body wherever the body is in the way, then runs 50 frames before frame 0 so it already hangs. The Cape's 3D Model output is the character's parts plus the cape part; a Cape wired with a model that has no body (a 3D Object) says "Wire a 3D Character's 3D Model in". Cost for the mannequin's 17 capsules: about 0.7 ms (Phone), 2.8 ms (Normal), 11 ms (High) per frame of cloth.

## Cloth: how to use it

1. Add **Cloth**. A sheet falls over a ball straight away; there is nothing to wire. Press play to watch it fall. **Shape underneath** (Ball, Box, Nothing) changes what it falls on, only while nothing is wired.
2. To drop it on your own things, wire their 3D Model into **Drape over** (a 3D Object, 3D Character or 3D Modeler with its 3D Model output on; several are fine). The built-in shape goes away and the sheet falls on what you wired. A character gives a ghost sheet.
3. Wire any picture or video into **Cloth picture** to print it on the sheet.
4. **Size** is the width of the square sheet. **Drop height** is how high above the highest thing it starts. **Fabric** sets how light and floppy it is. **Wind** blows it (the direction is a setting too).
5. **Hold by**: None lets it fall freely. **Top edge** hangs it from a rod like a curtain behind the things; **Top corners** holds only two corners; **Four corners** holds it flat like a tent or hammock (it sags over what is under it).

What it touches: a part with a character body uses its capsules; a clearly round part (a 3D Object Sphere: every vertex about as far from the centre as the box is wide) is a sphere; any other part is a box fitted to its bounds under its placement (so a turned or scaled object is right; a cone or a torus is treated as its box). The ground is a flat floor at the lowest point of the wired things (not drawn; turn on Ground shadow to see one). At most 23 shapes count, the first ones in wire order. Only the models wired into Drape over matter. The sheet is simulated from frame 0 and falls from the first frame, like Flag, so play, scrub and export agree; a wired model that moves is looked at again every frame. Contact grips hard (friction 2), otherwise the weight of a big sheet pulls it off a small round thing like a head.

## Neural solver: how to use it

**Neural cloth is switched off for now** (2026-12-16: too slow, froze phones). The Solver setting is hidden, every project uses XPBD, and nothing downloads. The code stays; `NEURAL_CLOTH_ENABLED` in `src/engine/lib/cloth/neural/flag.ts` brings it back. What follows describes the switched-on behaviour.

Flag, Cape and Cloth each have a **Solver** setting (tick **Advanced settings** on the node). **XPBD** is the cloth described above and is the default, so old projects are unchanged. **Neural** makes finer, more natural folds, is much slower and works the cloth out first, then plays. It changes only the node it is set on.

1. Add a Flag (or a Cloth, or a cape). It moves straight away, as before.
2. Tick Advanced settings and set Solver to Neural.
3. The first time, press **Download Neural solver** (0.5 MB, once) under the Solver. Until then the node keeps moving with XPBD and says so: "XPBD cloth · Neural needs a 0.5 MB download". Nothing downloads without the press.
4. Wait while the node counts the frames ("Neural · simulating 42 of 300"), then play. When it is done the node says "Neural · done, 0.4 s per frame" and scrubbing and playing cost nothing. On a phone set Quality to Phone first: it is the quickest.
5. There is a template, **Neural cloth flag**.

Fallbacks (the setting stays Neural; the cloth shows XPBD and the node says why): the model is not downloaded; there is no model file (the command line); this device has no graphics device that can run it. If the cloth blows up the run holds its last good frame and says "Neural cloth became unstable here. Try a heavier Fabric or less Wind." In a live project the node warns "Neural cloth is worked out ahead of time and will not keep up live. Pick XPBD." A High quality render does not switch XPBD to Neural.

How it works: `lib/cloth/neural/` is a TypeScript and WebGPU port of NeDO (Neural Deformable Optimizer, Zhou, Zhou, Cao, Macklin, Chen, 2026, Apache-2.0). Each small step the energy gradient (inertia, gravity, stretch, bend, contact with the colliders) is fed to a small learned network that proposes the next move; a fixed number of those iterations per small step (5 Phone, 10 Normal, 15 High) replaces XPBD's link passes. Our wind force is added by us; the network was never trained with wind. The weights (`nedo-cloth-2026-12-05`, 113,574 numbers) are read by `neural/pt.ts` straight from the downloaded `.pt` file (the pickle is never run), `choose.ts` picks Neural or XPBD for a render, `node-solver.ts` is what the three nodes share (the setting, the notes, the preview budget), and `ClothRun` talks to either through the `ClothStepper` seam (`stepper.ts`). The Download section is `ui/inspector/ClothSolverPanel.tsx`.

Preview renders stop after 250 ms of stepping and show the newest frame reached (`ctx.provisional`); an export does all the work first. The run-up before frame 0 is cut to 6 frames (a flag in still air normally 140, in wind 40; a cape 50), because each frame costs far more.

Measured cost per frame of cloth on the test machine's software GPU (lavapipe, a processor pretending to be a graphics card, so the real figure on a real card is far lower): Phone about 2 s, Normal about 12 s, High about 49 s (`BENCH_RUN=1`, `neural/bench.test.ts`). Multiply-adds per frame: 2.0 G, 13.3 G, 55.4 G. A card doing 30 to 100 G per second takes roughly 0.02 to 0.07 s at Phone and 0.15 to 0.45 s at Normal; a phone 0.5 to 2 s at Phone. These are estimates until measured on a real card.

Limits: Neural cloth can still pass through itself for now (self contact is not in this version). The network was trained on garments on bodies, not flags or sheets, so a flag in strong wind is not what it was trained for. Tests use tiny cloths because lavapipe is slow.

## The method

Small-steps XPBD (Macklin, Storey, Lu, Terdiman, Chentanez, Jeschke, Müller, "Small Steps in Physics Simulation", 2019): every frame is cut into a few small steps (5 for Phone, 8 for Normal, 12 for High) and each step makes one pass over the cloth's links. The cloth is a grid of points joined by stretch links (rows and columns), shear links (diagonals) and bend links (skipping one point), each with its own stiffness. Air acts on every triangle from its speed relative to the wind (pressure on the face plus a little lift); gusts and turbulence come from seeded noise of time and place, never `Math.random`. Pinned points follow a target that may move every frame, and colliders (sphere, capsule, box, ground plane) have their positions interpolated across the small steps, so a moving collider pushes the cloth instead of jumping through it. Cost on a desktop CPU: about 0.4 ms (Phone), 2 ms (Normal), 6 ms (High) per frame including the mesh.

## For more nodes

- `lib/cloth/solver.ts`: `new Cloth(settings)`, `cloth.reset(positions, pinTargets?)`, `cloth.step({ pins, wind, colliders })`, `cloth.pos`. Particle (i, j) = `j * nx + i`, row 0 on top. `settings.pins` lists pinned particles; `frame.pins` has their x, y, z targets per frame.
- Colliders: `{ kind: 'capsule', a, b, radius }` (arms, legs, torso), `sphere`, `box` (centre, half sizes, quaternion), `plane`. Keep the same list order from frame to frame so they can be interpolated.
- `lib/cloth/run.ts`: the frame cache (`getClothRun`, `clothSignature`, `run.ensure(frame, inputsAt)`, `run.positions(k)`), like the Physics node's.
- `lib/cloth/cape.ts` and `lib/cloth/drape.ts`: the layout, start pose, pins and colliders of the Cape and Cloth nodes; `lib/cloth/bodies.ts`: reading a character's body and fitting shapes from the 3D Model wire. `run.memo` keeps what a node worked out from frame 0 (wind, start pose) with the run.
- `lib/cloth/mesh.ts`: `clothGridMesh(nx, ny, positions, { liveKey, material })` makes the live double-sided mesh for the 3D Model wire.
- A picture on a 3D Model part: set `ModelPart.material` to a Material with a Color map (`withPictureColor(null, picture)`); the 3D Scene draws that picture on the part (`renderModelParts`), and the engine keeps the picture alive with the model value.

## Known limits

- Cape and Cloth look at a wired character or model at every simulated frame with `ctx.pull` (only when it changes in time). A source that is not the same every time it is asked (a live camera) can give a cape that does not match what is on screen now.
- Cape: the collision shapes are the character's capsules (the same rounded stand-in as the Solid), so a very loose or oversized garment in a file can poke through the cape by a couple of centimetres. Only the first part with a body is dressed.
- Cloth: a cone, a torus or a bowl is treated as its box; a long thin cloth can slip through a very small thing between two points of cloth.

- No self-collision: cloth can pass through itself, so a limp flag in still air folds into a bundle whose layers cross each other. The pole and ground are solid.
- Colliders that move faster than about a cloth thickness per small step can still tunnel.
- The flag is attached along its whole pole edge and does not turn round the pole by itself: Wind direction sets where it streams.
