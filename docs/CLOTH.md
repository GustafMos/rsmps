# Cloth and the Flag node

Real-time cloth that behaves the same every time you play, scrub or export. The first user is the **Flag** node; the Cape and Cloth drape nodes will use the same solver (`src/engine/lib/cloth/`).

## Flag: how to use it

1. Add **Flag** (Add menu, search "flag"). A red flag on a pole waves straight away. There is nothing to wire.
2. Wire any picture or video into **Flag picture**. The picture is printed on the cloth and the flag takes the picture's shape, so nothing is stretched. A video updates on the flag every frame.
3. Turn **Wind** up or down (0 = still air, the flag hangs down along the pole) and set **Wind direction** (0 = streams to the right, 90 = away from you). **Gusts** make the wind swell and drop. **Fabric** (Silk, Cotton, Canvas, Heavy) sets how light and floppy the cloth is. **Width** sets the size; **Pole** shows or hides the pole.
4. Press **Put in a 3D Scene** (in the Flag's settings, or its right-click menu) to stand the flag next to other 3D models. The picture travels with the 3D Model wire and shows in the scene too.
5. On a phone set **Quality** to Phone (about 20 x 20 points of cloth). High looks smoothest (about 60 x 40).

The flag is simulated from frame 0 and every frame is kept, so playing, scrubbing and exporting always show the same flag. With Loop on it starts over at every loop.

## The method

Small-steps XPBD (Macklin, Storey, Lu, Terdiman, Chentanez, Jeschke, Müller, "Small Steps in Physics Simulation", 2019): every frame is cut into a few small steps (5 for Phone, 8 for Normal, 12 for High) and each step makes one pass over the cloth's links. The cloth is a grid of points joined by stretch links (rows and columns), shear links (diagonals) and bend links (skipping one point), each with its own stiffness. Air acts on every triangle from its speed relative to the wind (pressure on the face plus a little lift); gusts and turbulence come from seeded noise of time and place, never `Math.random`. Pinned points follow a target that may move every frame, and colliders (sphere, capsule, box, ground plane) have their positions interpolated across the small steps, so a moving collider pushes the cloth instead of jumping through it. Cost on a desktop CPU: about 0.4 ms (Phone), 2 ms (Normal), 6 ms (High) per frame including the mesh.

## For the next nodes

- `lib/cloth/solver.ts`: `new Cloth(settings)`, `cloth.reset(positions, pinTargets?)`, `cloth.step({ pins, wind, colliders })`, `cloth.pos`. Particle (i, j) = `j * nx + i`, row 0 on top. `settings.pins` lists pinned particles; `frame.pins` has their x, y, z targets per frame.
- Colliders: `{ kind: 'capsule', a, b, radius }` (arms, legs, torso), `sphere`, `box` (centre, half sizes, quaternion), `plane`. Keep the same list order from frame to frame so they can be interpolated.
- `lib/cloth/run.ts`: the frame cache (`getClothRun`, `clothSignature`, `run.ensure(frame, inputsAt)`, `run.positions(k)`), like the Physics node's.
- `lib/cloth/mesh.ts`: `clothGridMesh(nx, ny, positions, { liveKey, material })` makes the live double-sided mesh for the 3D Model wire.
- A picture on a 3D Model part: set `ModelPart.material` to a Material with a Color map (`withPictureColor(null, picture)`); the 3D Scene draws that picture on the part (`renderModelParts`), and the engine keeps the picture alive with the model value.

## Known limits

- No self-collision: cloth can pass through itself, so a limp flag in still air folds into a bundle whose layers cross each other. The pole and ground are solid.
- Colliders that move faster than about a cloth thickness per small step can still tunnel.
- The flag is attached along its whole pole edge and does not turn round the pole by itself: Wind direction sets where it streams.
