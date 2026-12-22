# Model Array

_Generate_

Puts many copies of a 3D model in a row, grid, ring, scatter or list. With a surface wired, each copy stands on it.

## How to use

1. Wire a 3D Model into Model. Cubes show until you do. Wire several and each copy takes one of them.
2. Pick a Layout and set how many and how far apart.
3. Wire a ground model (a terrain or a shape) into Surface to stand the copies on it. Use the Variety settings (turn, size, height, color) so they do not look alike.
4. Wire the 3D Model output into a 3D Scene. Add the surface there too. For boats, wire a Water Surface's Water into Water: each copy rides the waves on its own.

## Needs to be wired

- **Model** _(needed)_: Wire a 3D Model into Model (cubes show until you do).

## In more detail

Makes many copies of 3D Models: in a row, a grid, a ring, scattered or at places you list. Wire a surface and they stand on it. Copies share the mesh, so thousands stay fast.

## Settings

- **Layout**: Choices: Row; Grid; Ring; Scatter; List. Starts as Row.
- **Count**: How many copies. Starts at 5. Goes from 1 to 20000, whole numbers only.
- **Count X**: Starts at 4. Goes from 1 to 200, whole numbers only.
- **Count Y**: Starts at 1. Goes from 1 to 200, whole numbers only.
- **Count Z**: Starts at 4. Goes from 1 to 200, whole numbers only.
- **Spacing X**: Distance between neighbours, scene units. Starts at 1.6. At least -1000000.
- **Spacing Y**: Height between layers. Starts at 1.6. At least -1000000.
- **Spacing Z**: Distance between rows, away from the camera. Starts at 1.6. At least -1000000.
- **Ring radius**: Starts at 3. Goes from 0 to 1000.
- **Start angle**: 0 is the far side of the ring. Starts at 0 degrees. Goes from -360 to 360.
- **End angle**: Starts at 360 degrees. Goes from -360 to 720.
- **Face outward**: A switch, on to start with.
- **Area width**: Scattered around the scene's middle. Starts at 10. Goes from 0 to 1000.
- **Area depth**: Starts at 10. Goes from 0 to 1000.
- **Min distance**: No two copies closer than this. When the area is full, fewer are placed. Starts at 0.5. Goes from 0 to 100.
- **Places**: One row per copy: [x, y, z, turn in degrees, size]. Turn and size may be left out. Text, starting as "[[-2, 0, 0], [0, 0, 1, 30, 1.4], [2, 0, …".
- **Order**: With several models wired: which one each copy takes. Choices: In turn; Random. Starts as In turn.
- **Turn variety**: Each copy turns by a random amount; 1 = any direction. Starts at 0. Goes from 0 to 1.
- **Size variety**: Some copies bigger, some smaller. Starts at 0. Goes from 0 to 1.
- **Color variety**: Each copy a slightly different shade, also with a Material. Starts at 0. Goes from 0 to 1.
- **Height variety**: Some copies taller, some lower; they stay on their foot. Windows and doors stretch too, so about 0.2 suits houses. Starts at 0. Goes from 0 to 1.
- **Color choices** _(advanced)_: One line per part: walls: #c0392b, #f3d9b1. Each copy takes one. "*:" means every part; a color such as #f1e6d0: means the parts of that color. Text.
- **Seed**: Another number gives another arrangement. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Lean with it**: 0 = upright, 1 = tilted like the ground under it. Starts at 0. Goes from 0 to 1.
- **Steepest**: Copies on ground steeper than this are left out. Starts at 90 degrees. Goes from 0 to 90.
- **Lowest** _(advanced)_: No copies on ground below this height. -1000 = off. Starts at -1000. At least -10000000.
- **Keep at most** _(advanced)_: Stops after this many copies have found ground. Ask for more in Count than you keep, so the ones left out are replaced. 0 = off. Starts at 0. Goes from 0 to 20000, whole numbers only.
- **Highest** _(advanced)_: No copies on ground above this height. 1000 = off. Starts at 1000. At least -10000000.
- **Sink**: Pushes copies into the ground. Starts at 0. At least -1000000.
- **Rocking** _(advanced)_: With Water wired: how much each copy tips with the slope of the waves. 0 = only goes up and down. Starts at 1. Goes from 0 to 2.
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

- [Model](../wires/model.md) _(optional)_: A real 3D model made of meshes. Takes several wires.
- [Surface](../wires/model.md) _(optional)_: A real 3D model made of meshes.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Water](../wires/water.md) _(optional)_: A water surface: its level, waves and tint.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Connect next

- [Group 3D](group-3d.md)
- [3D Scene](scene-3d.md)
- [Copies Along Path](copies-path.md)
- [Scatter on Surface](scatter-surface.md)
