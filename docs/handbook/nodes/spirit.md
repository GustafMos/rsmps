# Spirit

_Fire, Smoke & Water_

A figure made of stars that lifts out of a body and floats up.

## How to use

1. Add it: a figure of stars already rises over black.
2. Wire the 3D Model of a second 3D Character (same clothes, standing, for example the Float move of Action Sequence) into Shape, and the 3D Model of the fallen one into Leaves: it starts inside that body and turns upright as it goes.
3. For a scene, wire the 3D Scene's picture into Picture, its Camera into Camera and its Depth into Depth. Start, Rise and Seconds set when and how far; Ghosts the fainter copies; Dissolve how long it takes to scatter at the end.

## In more detail

A glowing figure of little stars that rises out of a body: it starts inside it, turns upright while it floats up, leaves fainter copies and falling stars below, and can dissolve at the end. Wire a 3D Character into Shape, the body it leaves into Leaves, and your scene's picture, camera and depth.

## Settings

- **Start**: When it begins to rise. Starts at 0.5 seconds. Goes from 0 to 36000.
- **Rise**: How far up it goes, in scene units. Starts at 0.8. Goes from -50 to 50.
- **Seconds**: How long the way up takes. Starts at 4 seconds. Goes from 0.1 to 600.
- **Color**: A color, starting at #9ec2ff.
- **Stars**: Starts at 520. Goes from 10 to 20000, whole numbers only.
- **Star size**: Width of a star in scene units. Some are bigger. Starts at 0.04. Goes from 0.002 to 2.
- **Twinkle**: Starts at 0.7. Goes from 0 to 1.
- **Drift**: How much the stars wander from their places. Starts at 0.4. Goes from 0 to 3.
- **Ghosts**: Fainter earlier copies, a little lower. Starts at 4. Goes from 0 to 8, whole numbers only.
- **Dissolve**: Seconds to scatter upward once it has arrived. 0 = it stays. Starts at 0 seconds. Goes from 0 to 60.
- **Glow** _(advanced)_: The faint see-through light of the body between the stars. Starts at 0.45. Goes from 0 to 2.
- **Shows through** _(advanced)_: How far behind a surface a star may be and still show, so it can leave a body it starts inside. Starts at 0.2. Goes from 0 to 50.
- **Seed** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.

## Wires in

- [Picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Depth](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Shape](../wires/model.md) _(optional)_: A real 3D model made of meshes.
- [Leaves](../wires/model.md) _(optional)_: A real 3D model made of meshes.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [3D Character](character-3d.md)
- [Action Sequence](action-sequence.md)
- [3D Scene](scene-3d.md)
