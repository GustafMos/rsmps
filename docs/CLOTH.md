# Cloth and the Flag node

Real-time cloth that behaves the same every time you play, scrub or export. Three nodes use the same solver (`src/engine/lib/cloth/`): **Flag**, **Cape** and **Cloth**.

## Flag: how to use it

1. Add **Flag** (Add menu, search "flag"). A red flag on a pole waves straight away. There is nothing to wire.
2. Wire any picture or video into **Flag picture**. The picture is printed on the cloth and the flag takes the picture's shape, so nothing is stretched. A video updates on the flag every frame.
3. Turn **Wind** up or down (0 = still air, the flag hangs down along the pole) and set **Wind direction** (0 = streams to the right, 90 = away from you). **Gusts** make the wind swell and drop. **Fabric** (Silk, Cotton, Canvas, Heavy) sets how light and floppy the cloth is. **Width** sets the size; **Pole** shows or hides the pole.
4. Press **Put in a 3D Scene** (in the Flag's settings, or its right-click menu) to stand the flag next to other 3D models. The picture travels with the 3D Model wire and shows in the scene too.
5. On a phone set **Quality** to Phone (about 20 x 20 points of cloth). High looks smoothest (about 60 x 40).

The flag is simulated from frame 0 and every frame is kept, so playing, scrubbing and exporting always show the same flag. With Loop on it starts over at every loop.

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
