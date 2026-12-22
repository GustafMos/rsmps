# Copies Along Path

_Curves & Paths_

Puts many copies of a 3D model along a path, each one turned to face the way the path goes.

## How to use

1. Wire a Path into Path (from 3D Path or Draw Path).
2. Wire a 3D Model into 3D Model: on a 3D Object, turn on its 3D Model output and wire that in. The copies appear.
3. Set how many copies (Count) and how big (Size). End size makes them grow or shrink along the line.
4. To make them travel, set Laps per loop to 1 (or more), or wire a number into Slide. Turn off Face along it to keep every copy the way it was.

## Needs to be wired

- **Path** _(needed)_: Wire a path into Path (from 3D Path or Draw Path).
- **3D Model** _(needed)_: Wire a 3D Model (e.g. from a 3D Object's 3D Model output).

## In more detail

Places copies of a 3D model along a Path, each turned to face along it. Slide them along the path to make a parade, a conveyor or a ring of objects. The 3D Model output goes into a 3D Scene or another 3D node.

## Settings

- **Count**: How many copies. Starts at 8. Goes from 1 to 300, whole numbers only.
- **Size**: How big each copy is (its longest side), in scene units. A 3D Path of Size 3 is 3 units wide. Starts at 0.8. Goes from 0.01 to 20.
- **End size**: 1 = all the same size. 0.2 = the last copy is a fifth the size of the first. 2 = twice as big. Starts at 1. Goes from 0.05 to 10.
- **Face along it**: Turns every copy to point the way the path goes. Off: all copies stay as they were. A switch, on to start with.
- **Slide**: Moves all the copies along the path (1 = once round, so 0 and 1 look the same). Wire a number to animate it. Starts at 0. Goes from 0 to 1.
- **Laps**: How many times the copies travel the whole path: per loop (whole, so it closes exactly) or per second. 0 = they stand still. Starts at 0 cycles per loop, or per second (the unit button). Goes from 0 to 16, whole numbers only.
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

## Wires in

- [Path](../wires/path.md) _(needed)_: A curve or route through space (drawn on the picture or a 3D path) that things can follow.
- [3D Model](../wires/model.md) _(needed)_: A real 3D model made of meshes.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Connect next

- [3D Path](path-3d.md)
- [Follow Path](follow-path.md)
- [3D Object](object-3d.md)
- [3D Array](array-3d.md)
