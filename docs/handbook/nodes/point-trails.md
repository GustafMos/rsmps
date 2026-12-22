# Point Trails

_Points_

Each point leaves a trail of where it was in the last frames, so moving points get tails. Points that stand still have no visible tail.

## How to use

1. Wire points that move into Points (for example Simulate Points, or To Points then Noise Move with Speed above 0). Press play: the lines show as a picture, each with a tail.
2. Length in frames is how far back the tail reaches. Fade out makes the tail thin and dark toward its end. Advanced: Frames apart skips frames for a longer tail with fewer points.
3. Wire the Points output into Draw Points to see the trail as dots. Every trail point knows how far back it is (its age, 0 = now), its speed and its point number, so Set Attribute and Group Points can use them.
4. Wire 3D Model into a 3D Scene for real lines, or the Picture into Glow. Up to 120 frames; a long tail on very many points is cut shorter, and only the first 120,000 line pieces are drawn.

## Needs to be wired

- **Points** _(needed)_: Wire points that move into Points (for example Simulate Points).

## In more detail

Gives every moving point a tail: a trail of where it was over the last few frames, as lines and as a string of points. Put it after Simulate Points or Noise Move and the dots become comets.

## Settings

- **Length in frames**: How many frames back each tail reaches. A longer tail on very many points is cut shorter (up to 1,500,000 points in all). Starts at 10. Goes from 1 to 120, whole numbers only.
- **Fade out**: On: the tail gets thinner and darker toward its end, and its points get smaller. A switch, on to start with.
- **Color**: Choices: Color of the points; One color. Starts as Color of the points.
- **Line color**: A color, starting at #99d9ff.
- **Frames apart** _(advanced)_: 1 = a point for every frame. 3 = one for every third frame: the same tail length (Length in frames) is covered with a third of the points. Starts at 1. Goes from 1 to 30, whole numbers only.
- **Thickness** _(advanced)_: How thick the lines are at the head, in scene units. 0 = worked out from the spacing of the points. Starts at 0. Goes from 0 to 5.
- **View: turn** _(advanced)_: Which side it is seen from. Ignored when a Camera is wired in. Starts at 30 degrees. Goes from -180 to 180.
- **View: height** _(advanced)_: How high the built-in camera looks down from. Ignored when a Camera is wired in. Starts at 28 degrees. Goes from -80 to 89.
- **Frame X** _(advanced)_: Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame Y** _(advanced)_: Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame size** _(advanced)_: How much of the frame everything fills. Ignored when a Camera is wired in. Starts at 1.1 of the picture size (0 to 1). Goes from 0.02 to 3.
- **Built-in camera** _(advanced)_: Choices: Perspective; Orthographic. Starts as Perspective.
- **Perspective** _(advanced)_: Starts at 30 degrees. Goes from 5 to 90.
- **Light azimuth** _(advanced)_: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Shininess** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Highlight focus** _(advanced)_: Starts at 32. Goes from 2 to 256.
- **Cel shading** _(advanced)_: Posterises the light into a few flat bands. Great for pixel art. A switch, off to start with.
- **Shading bands** _(advanced)_: Starts at 3. Goes from 2 to 8, whole numbers only.
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera with "Match the room's light"), use it instead of the light below. No effect with other cameras. A switch, on to start with.
- **Live delay** _(advanced)_: On a live source: By pictures counts drawn pictures, so the delay grows when the computer is slow. By the clock keeps the delay the same in seconds and gets choppier instead. Choices: By pictures; By the clock. Starts as By pictures.

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Picture](../wires/image.md): A picture (one frame of a picture or video).
- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Connect next

- [Simulate Points](simulate-points.md)
- [Noise Move](noise-move-points.md)
- [Draw Points](draw-points.md)
- [Connect Points](join-nearby-points.md)
- [Echo](echo.md)
