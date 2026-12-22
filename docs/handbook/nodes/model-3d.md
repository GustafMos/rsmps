# 3D Model

_Generate_

Renders an imported 3D model (.glb, self-contained .gltf, or .obj) with the same cameras and lighting as the 3D Object node.

## How to use

1. It already works on its own. To feed it, wire a picture into Size from.
2. Choose your file in 3D model. Change Fit to view, Move X and Move Y in the panel until it looks right. Fit to view: Center the model and scale it to fill the same space as the 3D Object shapes.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## In more detail

Renders an imported 3D model (.glb, self-contained .gltf, or .obj) with the same cameras and lighting as the 3D Object node. Up to 2 million triangles; Draco/meshopt-compressed and multi-file .gltf are not supported (export as .glb). Skins and animations are ignored.

## Settings

- **3D model**: A .glb, .gltf or .obj file. With several files, each batch item uses its own. Your own files: drop them on the node or choose them here.
- **Fit to view**: Center the model and scale it to fill the same space as the 3D Object shapes. A switch, on to start with.
- **Move X**: Scene units. Starts at 0. Goes from -20 to 20.
- **Move Y**: Up is positive. Starts at 0. Goes from -20 to 20.
- **Move Z**: Away from the camera is positive. Starts at 0. Goes from -20 to 20.
- **Model scale**: Starts at 1. Goes from 0.01 to 20.
- **Scale X** _(advanced)_: Makes the object longer or shorter along its own X axis (width). Size still scales all of it. Starts at 1. Goes from 0.01 to 100.
- **Scale Y** _(advanced)_: Makes the object taller or flatter along its own Y axis (height). Starts at 1. Goes from 0.01 to 100.
- **Scale Z** _(advanced)_: Makes the object deeper or thinner along its own Z axis (depth). Starts at 1. Goes from 0.01 to 100.
- **Rotate X**: Tilt. Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Y**: Turn. Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Z**: Roll. Starts at 0 degrees. Goes from -360 to 360.
- **Spin X** _(advanced)_: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin Y**: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin Z** _(advanced)_: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin around** _(advanced)_: Own axes: the object spins about itself however it is tilted, like a tilted record turning on its spindle. Scene's axes: it spins about the upright and level directions of the scene, so a tilted object wobbles round. Choices: The object's own axes; The scene's axes. Starts as The object's own axes.
- **Pivot X** _(advanced)_: The point the object turns and resizes around, measured from its middle (before scale). 0, 0, 0 = the middle. Changing it here moves Move X / Y / Z too, so the object stays where it is. Starts at 0. Goes from -20 to 20.
- **Pivot Y** _(advanced)_: Up is positive. A standing object turns on its feet with the pivot at its lowest point. Starts at 0. Goes from -20 to 20.
- **Pivot Z** _(advanced)_: Starts at 0. Goes from -20 to 20.
- **Shading** _(advanced)_: Choices: Smooth; Flat; Unlit. Starts as Smooth.
- **Color** _(advanced)_: Choices: As in the file; Tint the file’s colors; One flat color. Starts as As in the file.
- **Tint / color**: A color, starting at #ccccd9.
- **Crisp texture** _(advanced)_: Nearest-neighbor texture sampling, for pixel-art textures. A switch, off to start with.
- **Show back faces** _(advanced)_: Draw both sides of every triangle, not only the ones the file marks double-sided. A switch, off to start with.
- **Wireframe overlay** _(advanced)_: Limited to 300,000 triangles. A switch, off to start with.
- **Wireframe color** _(advanced)_: A color, starting at #000000.
- **Built-in camera** _(advanced)_: Choices: Perspective; Orthographic. Starts as Perspective.
- **Perspective** _(advanced)_: Starts at 30 degrees. Goes from 5 to 90.
- **Frame X** _(advanced)_: Ignored when a Camera is wired in. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame Y** _(advanced)_: Position in the frame (built-in camera only). Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame size** _(advanced)_: Fraction of the frame’s shorter side. Ignored when a Camera is wired in. Starts at 0.6 of the picture size (0 to 1). Goes from 0.02 to 3.
- **Light azimuth** _(advanced)_: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Shininess** _(advanced)_: Starts at 0.2. Goes from 0 to 1.
- **Highlight focus** _(advanced)_: Starts at 32. Goes from 2 to 256.
- **Cel shading** _(advanced)_: Posterises the light into a few flat bands. Great for pixel art. A switch, off to start with.
- **Shading bands** _(advanced)_: Starts at 3. Goes from 2 to 8, whole numbers only.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Texture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [3D Object](object-3d.md)
- [3D Modeler](modeler-3d.md)
- [Noise Deform 3D](lumpy-3d.md)
- [Model Part](model-part.md)
