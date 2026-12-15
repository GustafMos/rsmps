# Join Nearby Points

_Points_

Connects every point to the few points nearest to it with thin lines, so a cloud of dots becomes a web.

## How to use

1. Wire Points in (for example from To Points). The lines show as a picture straight away.
2. Links per point sets how many lines leave each point. Longest line stops very long lines (0 works it out for you).
3. Pick the Line color, or choose Color of the points so each line fades from one point's color to the other.
4. For glowing threads wire the Picture into Glow. To place them in a 3D scene, wire 3D Model into a 3D Scene. Up to 120,000 lines.

## Needs to be wired

- **Points** _(needed)_: Wire Points in (for example from To Points).

## In more detail

Draws a thin line from each point to its nearest neighbours: a constellation or network look. The lines are a real 3D Model, shown as a picture straight away; wire the Picture into Glow for shining threads.

## Settings

- **Links per point**: How many nearest points each point reaches out to. Two points that pick each other share one line. Starts at 3. Goes from 1 to 12, whole numbers only.
- **Longest line**: No line is longer than this, in scene units. 0 = worked out from how the points are spread. Starts at 0. Goes from 0 to 1000.
- **Color**: Choices: One color; Color of the points. Starts as One color.
- **Line color**: A color, starting at #99d9ff.
- **Thickness**: How thick the lines are, in scene units. 0 = a thin line worked out from the spacing of the points. Starts at 0. Goes from 0 to 5.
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

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Picture](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Connect next

- [To Points](to-points.md)
- [Draw Points](draw-points.md)
- [Glow](glow.md)
- [3D Scene](scene-3d.md)

## See it working

These templates use it. Open one and press play.

- **Lines between nearby dots** (template): A ball of dots joined by thin glowing lines, like a constellation or a network. Change Links per point on Join Nearby Points, or swap the ball for your own model or picture.
