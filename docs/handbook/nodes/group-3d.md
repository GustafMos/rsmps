# Group 3D

_Generate_

Makes several 3D Models behave as one: one Move, Rotate and Size for all of them. A group can go into another group.

## How to use

1. Wire two or more 3D Models into Models (from a 3D Modeler, 3D Object or another Group 3D). They now move together.
2. Set Move, Rotate and Size; Pivot chooses the point they turn around. A boat: model its waterline at height 0 and wire a Water Surface's Water into Water.
3. To drive it, wire Follow Path's Motion into Motion. For wheels: group each wheel on its own, set Pivot to Middle, set Roll radius to the wheel's radius and wire Follow Path's Distance into Distance.
4. Wire the 3D Model output into a 3D Scene.

## Needs to be wired

- **Models** _(needed)_: Wire 3D Models into Models.

## In more detail

Joins 3D Models into one thing: move, turn, size or spin them together, ride them along a path, float them on water, or roll them like a wheel. Groups can go inside groups.

## Settings

- **Move X**: Scene units. Starts at 0. At least -10000000.
- **Move Y**: Up is positive. Starts at 0. At least -10000000.
- **Move Z**: Away from the camera is positive. Starts at 0. At least -10000000.
- **Size**: 1 is the size the models have, 2 is twice as big. Starts at 1. At least 0.
- **Rotate X**: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Y**: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Z**: Starts at 0 degrees. Goes from -360 to 360.
- **Spin X** _(advanced)_: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin Y** _(advanced)_: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin Z** _(advanced)_: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Steps** _(advanced)_: The spin moves in jumps, this many a turn (60 for a clock hand). 0 = smooth. Starts at 0. Goes from 0 to 3600, whole numbers only.
- **Step overshoot** _(advanced)_: Each jump swings a little past its mark and settles. Starts at 0. Goes from 0 to 1.
- **Pivot**: The point everything turns and grows around. Origin is the scene's 0, 0, 0; Middle is the middle of the group, of everything wired in (a wheel's axle). Choices: Origin; Middle; Custom. Starts as Origin.
- **Pivot X**: Starts at 0. At least -10000000.
- **Pivot Y**: Starts at 0. At least -10000000.
- **Pivot Z**: Starts at 0. At least -10000000.
- **Roll radius**: For wheels: the wheel's radius. The group turns by Distance / radius. 0 = off. Starts at 0. At least 0.
- **Distance**: How far it has rolled, in scene units. Wire Follow Path's Distance here. Starts at 0. At least -100000000.
- **Roll axis**: The axle. X rolls forward toward +Z (the way Follow Path faces), Z rolls forward toward +X. Choices: X; Y; Z. Starts as X.
- **Rocking** _(advanced)_: With Water wired: how much it tips with the slope of the waves. 0 = only goes up and down. Big hulls already tip less than small things. Starts at 1. Goes from 0 to 2.
- **Speckle**: Small square patches of darker and lighter color on the surfaces, the same size on everything in the group. For ground and walls that look too flat. Starts at 0. Goes from 0 to 1.
- **Speckle size**: How wide one patch is, in scene units. Starts at 0.02. Goes from 0 to 10000.
- **Unit in metres** _(advanced)_: How many metres one unit is for the models wired in: 0.01 if they are built in centimetres. Only used when saving as .glb; the picture does not change. 0 = not set. Starts at 0. Goes from 0 to 1000.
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

- [Models](../wires/model.md) _(optional)_: A real 3D model made of meshes. Takes several wires.
- [Motion](../wires/motion.md) _(optional)_: Where a 3D object is and how it is turned (position, rotation, size).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Water](../wires/water.md) _(optional)_: A water surface: its level, waves and tint.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Connect next

- [Model Array](model-array.md)
- [Follow Path](follow-path.md)
- [3D Scene](scene-3d.md)
- [3D Modeler](modeler-3d.md)

## See it working

These templates use it. Open one and press play.

- **Ivy on a wall** (template): Ivy creeping over a stone wall with a window. Animate Growth to watch it spread, or change the wall: the ivy finds its way over the new shape.
