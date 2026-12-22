# Image to 3D

_Generate_

Turns a picture into a solid object: the picture is its front (and back) face, transparent pixels are holes and it has thickness.

## How to use

1. Wire a picture into Picture (a Side image and a Back image are optional).
2. Change Mode and Thickness until it looks right. For relief, wire a Depth map and raise Relief. Depth jumps: Cut leaves gaps, Join makes one solid block.
3. To stand it in a 3D Scene with other 3D objects, press Put in a 3D Scene (one tap), or wire its 3D Model output into a 3D Scene. The 3D Model has the relief when Depth jumps is Cut; with Join it is flat.
4. Depth is a second output for compositing: wire it into the nodes that use it.

## Needs to be wired

- **Picture** _(needed)_: Wire a picture here.

## In more detail

Turns a picture into a solid object: the picture is its front (and back) face, transparent pixels are holes and it has thickness. Pixel-art sprites become chunky voxel-like objects, logos get colored walls. Mix in a depth map for relief (a near thing and what is behind it can be cut into separate sheets, or joined into one block), or spin the silhouette around a vertical axis (Lathe) for a vase or bottle from a drawing. Works on animated and video input every frame; use the Camera node and the depth output for compositing. The 3D Model output puts the object in a 3D Scene together with other 3D models.

## Settings

- **Mode**: Choices: Extrude; Lathe. Starts as Extrude.
- **Thickness**: Scene units. The picture’s longer side is 2 units. Starts at 0.3. Goes from 0.01 to 4.
- **Alpha threshold** _(advanced)_: Pixels with less alpha than this are holes. Starts at 0.5. Goes from 0 to 1.
- **Silhouette grid** _(advanced)_: 0 = automatic: follows the art grid of a pixelated picture; on a live picture up to 256 cells so it keeps up; otherwise up to 1024. Type a number for more precise outlines. Starts at 0. Goes from 0 to 1024, whole numbers only.
- **Edge style** _(advanced)_: Choices: Automatic; Blocky; Smooth. Starts as Automatic.
- **Bevel** _(advanced)_: 0 = sharp edges. Starts at 0. Goes from 0 to 0.5.
- **Side walls** _(advanced)_: Choices: Edge pixels; One color; Side image; Edge pixels, darkened. Starts as Edge pixels.
- **Wall color** _(advanced)_: Wire a picture to wrap it around the walls (the same way as the Side picture, which wins if both are wired). A color, starting at #8c8c99.
- **Wall brightness** _(advanced)_: Starts at 0.6. Goes from 0 to 1.5.
- **Back face** _(advanced)_: Ignored when a Back image is wired. Same = the picture shows through (reads reversed from behind); Mirrored reads correctly from behind. Choices: Same picture; Mirrored picture; One color. Starts as Same picture.
- **Back color** _(advanced)_: Wire a picture to put it on the back (the Back picture wins if both are wired). A color, starting at #80808c.
- **Relief**: Wire a Depth map: bright parts stand out by this many units (negative = sink in). The walls follow. Starts at 0. Goes from -1 to 1.
- **Relief both sides** _(advanced)_: A switch, off to start with.
- **Depth jumps**: Cut makes separate sheets with a gap between a near thing and what is behind it, each as thick as Thickness (to fill the gap, put a picture behind it). Join is one solid block with a slope, right for coins and logos. Choices: Cut; Join. Starts as Cut.
- **Jump size** _(advanced)_: How big a step in the Depth map counts as a jump, as a share of its whole range. Lower cuts more. Starts at 0.15. Goes from 0.02 to 1.
- **Edge depth** _(advanced)_: Near the outline the depth is taken from further inside, so the rim does not fall back to the background’s depth. 0 = off. Starts at 0.03. Goes from 0 to 0.1.
- **Move X**: Scene units (the object is about 2 wide). Wire a number here to move it. Starts at 0. Goes from -20 to 20.
- **Move Y**: Up is positive. Starts at 0. Goes from -20 to 20.
- **Move Z**: Away from the camera is positive. Starts at 0. Goes from -20 to 20.
- **Object scale**: Starts at 1. Goes from 0.01 to 20.
- **Frame X** _(advanced)_: Ignored when a Camera is wired in. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame Y** _(advanced)_: Position in the frame (built-in camera only). Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame size** _(advanced)_: Fraction of the frame’s shorter side. Ignored when a Camera is wired in. Starts at 0.6 of the picture size (0 to 1). Goes from 0.02 to 3.
- **Built-in camera** _(advanced)_: Choices: Perspective; Orthographic. Starts as Perspective.
- **Perspective** _(advanced)_: Higher = camera closer, stronger perspective. Starts at 30 degrees. Goes from 5 to 90.
- **Rotate X**: Tilt. Starts at 25 degrees. Goes from -360 to 360.
- **Rotate Y**: Turn. Starts at 35 degrees. Goes from -360 to 360.
- **Rotate Z**: Roll. Starts at 0 degrees. Goes from -360 to 360.
- **Spin X** _(advanced)_: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin Y**: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin Z** _(advanced)_: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin around** _(advanced)_: Own axes: the object spins about itself however it is tilted, like a tilted record turning on its spindle. Scene's axes: it spins about the upright and level directions of the scene, so a tilted object wobbles round. Choices: The object's own axes; The scene's axes. Starts as The object's own axes.
- **Light azimuth** _(advanced)_: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Shininess** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Highlight focus** _(advanced)_: Starts at 32. Goes from 2 to 256.
- **Cel shading** _(advanced)_: Posterises the light into a few flat bands. Great for pixel art. A switch, off to start with.
- **Shading bands** _(advanced)_: Starts at 3. Goes from 2 to 8, whole numbers only.
- **Rim light** _(advanced)_: Light on the edges facing away from the viewer (a cheap matcap look). Starts at 0. Goes from 0 to 1.
- **Ambient occlusion** _(advanced)_: Darkens creases and contact areas (5 extra distance reads per pixel). Starts at 0.5. Goes from 0 to 1.
- **Soft shadows** _(advanced)_: The object shadows itself. Costs about 20 extra steps per pixel. A switch, off to start with.
- **Quality** _(advanced)_: Draft marches at half resolution (about 4x faster). High traces 4 rays per pixel. During playback at a reduced proxy the frame is already smaller. Choices: Draft; Normal; High. Starts as Normal.
- **Noise displace** _(advanced)_: Pushes the surface in and out with 3D noise. Deform amounts are in scene units. Starts at 0. Goes from -1 to 1.
- **Noise scale** _(advanced)_: Starts at 1.5. Goes from 0.1 to 10.
- **Noise cycles** _(advanced)_: 0 = still. Per loop it is whole cycles, so it loops exactly; or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from 0 to 8, whole numbers only.
- **Displace map** _(advanced)_: Wire a picture into Displace map: bright pushes out, dark pulls in. Starts at 0. Goes from -1 to 1.
- **Picture mapping** _(advanced)_: Choices: Triplanar; Cylindrical. Starts as Triplanar.
- **Inflate** _(advanced)_: Grows or shrinks the whole surface. Starts at 0. Goes from -1 to 1.
- **Twist** _(advanced)_: Degrees per unit of height. Starts at 0 degrees. Goes from -720 to 720.
- **Bend** _(advanced)_: Curls the object around the Z axis. Starts at 0. Goes from -2 to 2.
- **Taper** _(advanced)_: Narrower at the top (positive) or at the bottom (negative). Starts at 0. Goes from -1 to 1.
- **Morph to sphere** _(advanced)_: Starts at 0. Goes from 0 to 1.
- **Melt** _(advanced)_: Sags downward. Starts at 0. Goes from 0 to 1.
- **Explode** _(advanced)_: Splits the object into blocks that move apart. Starts at 0. Goes from 0 to 1.
- **Explode cycles** _(advanced)_: 0 = the amount above stays. 1 or more = it swells from 0 to the amount and back each cycle. Starts at 0 cycles per loop, or per second (the unit button). Goes from 0 to 8, whole numbers only.
- **Low-fi snap** _(advanced)_: Snaps the geometry to a coarse grid, like early 3D consoles. 0 = off. Models also get the classic screen-space wobble. Starts at 0. Goes from 0 to 64.

## Wires in

- [Picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Side image](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Back image](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Depth map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Displace map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Material](../wires/material.md) _(optional)_: What the surface of a 3D object looks like (color, shine, texture).
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Depth](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Connect next

- [SDF 3D](sdf-3d.md)
- [Particles](particles.md)
