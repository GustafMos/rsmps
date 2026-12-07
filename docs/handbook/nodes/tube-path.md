# Tube Along Path

_Curves & Paths_

Gives a path real thickness: a 3D tube, flat ribbon or square bar that follows the curve. It shows as a picture straight away.

## How to use

1. Wire a Path into Path (from 3D Path, or from Draw Path through a 3D Path). The tube appears.
2. Pick Round tube, Flat ribbon or Square bar, and set Thickness. End thickness below 1 makes it taper like a tentacle or tail.
3. To draw it on, wire a number that goes from 0 to 1 into How much (an Animate node does it). Without a wire, 1 = all of it.
4. Optional: wire a Camera to look from somewhere else. To stand it next to other 3D models, wire the 3D Model output into a 3D Scene.

## Needs to be wired

- **Path** _(needed)_: Wire a path into Path (from 3D Path or Draw Path).

## In more detail

Turns a Path into a real 3D tube, flat ribbon or square bar that follows it. Make it grow along the path to draw it on. The 3D Model output goes into a 3D Scene or another 3D node.

## Settings

- **Shape**: Round tube, a flat ribbon (wide, lying flat on a level path) or a square bar. Choices: Round tube; Flat ribbon; Square bar. Starts as Round tube.
- **Thickness**: How thick it is (half the width of a round tube), in scene units. A 3D Path of Size 3 is 3 units wide. Starts at 0.12. Goes from 0.005 to 5.
- **End thickness**: 1 = the same all along. 0 = it narrows to a point. 2 = it swells to twice as thick. Starts at 1. Goes from 0 to 2.
- **How much of it**: 0 = nothing yet, 1 = the whole path. Wire an Animate node (From 0, To 1) to draw it on. Starts at 1. Goes from 0 to 1.
- **Color**: A color, starting at #33d9ff.
- **Flat color**: Shows the color as it is, like a neon tube, with no light and shade. A switch, off to start with.
- **Smoothness** _(advanced)_: Corners round the tube. More = rounder and heavier. Starts at 12. Goes from 3 to 48, whole numbers only.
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
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Connect next

- [3D Path](path-3d.md)
- [Draw Path](draw-path.md)
- [3D Scene](scene-3d.md)
- [Copies Along Path](copies-path.md)

## See it working

These templates use it. Open one and press play.

- **Neon tube drawing on** (template): A glowing neon tube draws itself along a spiral, over and over. Change the shape on 3D Path, the thickness and color on Tube Along Path, or draw your own path.
