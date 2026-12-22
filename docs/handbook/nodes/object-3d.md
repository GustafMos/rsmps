# 3D Object

_Generate_

A lit 3D object with a transparent background. A camera only affects the objects wired to it, and you can use several cameras.

## How to use

1. Pick a shape (or your own model) and set its size and turn.
2. To make a 3D thing sit in your footage, turn on Catch shadows (it catches light and shadows) on a Plane lying on the ground and put it in the same 3D Scene: the plane stays invisible and only shows the shadows and fire light that fall on it.
3. To see it in your room, press Show in AR in its Camera section, then Start AR (Android Chrome) and tap the floor. To float it on water, press Put in water. To cut a hole, press Cut with another shape.
4. To put it in one scene with other models (they hide behind each other correctly), press Put in a 3D Scene. The 3D Model output carries the real shape; Edge bevel is not part of it.

## In more detail

A lit 3D object that can spin in a perfect loop: a primitive (cube, sphere, cylinder, cone, torus, pyramid, capsule, octahedron, plane) or your own model (choose "Custom model…" in Shape, then add a .glb, .gltf or .obj file). Transparent background.

## Settings

- **Shape**: Choices: Cube; Sphere; Cylinder; Cone; Torus; Pyramid; Capsule; Octahedron; Plane; Custom model…. Starts as Cube.
- **3D model**: A .glb, .gltf or .obj file (up to 2 million triangles; not Draco/meshopt-compressed, not multi-file .gltf). With several files, each batch item uses its own. Your own files: drop them on the node or choose them here.
- **Color**: Wire a picture to wrap it around the object like a Material color map (the object's own UVs, otherwise projected from three sides). A Material that has its own Color map wins. A color, starting at #5999f2.
- **Split into parts** _(advanced)_: Keeps the named objects of the file as separate parts, so a 3D Scene lists them and you can pop one out. Off: the whole file is one part. A switch, on to start with.
- **Model color** _(advanced)_: Choices: As in the file; Tint file colors; One flat color. Starts as As in the file.
- **Fit to view** _(advanced)_: Center the model and scale it to fill the same space as the primitives. A switch, on to start with.
- **Model shading** _(advanced)_: Choices: Smooth; Flat; Unlit. Starts as Smooth.
- **Crisp texture** _(advanced)_: Nearest-neighbor texture sampling, for pixel-art textures. A switch, off to start with.
- **Show back faces** _(advanced)_: Draw both sides of every triangle, not only the ones the file marks double-sided. A switch, off to start with.
- **Wireframe overlay** _(advanced)_: Limited to 300,000 triangles. A switch, off to start with.
- **Wireframe color** _(advanced)_: A color, starting at #000000.
- **Position X**: Scene units (the object is about 2 wide). Wire a number here to move it. Starts at 0. Goes from -20 to 20.
- **Position Y**: Up is positive. Starts at 0. Goes from -20 to 20.
- **Position Z**: Away from the camera is positive. Starts at 0. Goes from -20 to 20.
- **Frame X** _(advanced)_: Ignored when a Camera is wired in. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame Y** _(advanced)_: Position in the frame (built-in camera only). Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame size** _(advanced)_: Fraction of the frame’s shorter side. Ignored when a Camera is wired in. Starts at 0.6 of the picture size (0 to 1). Goes from 0.02 to 3.
- **Built-in camera** _(advanced)_: Choices: Perspective; Orthographic. Starts as Perspective.
- **Perspective** _(advanced)_: Higher = camera closer, stronger perspective. Starts at 30 degrees. Goes from 5 to 90.
- **Rotation X**: Tilt. Starts at 25 degrees. Goes from -360 to 360.
- **Rotation Y**: Turn. Starts at 35 degrees. Goes from -360 to 360.
- **Rotation Z**: Roll. Starts at 0 degrees. Goes from -360 to 360.
- **Size**: How big the object is: 1 is the normal size, 2 is twice as big. Starts at 1. Goes from 0.01 to 500.
- **Scale X** _(advanced)_: Makes the object longer or shorter along its own X axis (width). Size still scales all of it. Starts at 1. Goes from 0.01 to 100.
- **Scale Y** _(advanced)_: Makes the object taller or flatter along its own Y axis (height). Starts at 1. Goes from 0.01 to 100.
- **Scale Z** _(advanced)_: Makes the object deeper or thinner along its own Z axis (depth). Starts at 1. Goes from 0.01 to 100.
- **Spin X** _(advanced)_: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin Y** _(advanced)_: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin Z** _(advanced)_: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin around** _(advanced)_: Own axes: the object spins about itself however it is tilted, like a tilted record turning on its spindle. Scene's axes: it spins about the upright and level directions of the scene, so a tilted object wobbles round. Choices: The object's own axes; The scene's axes. Starts as The object's own axes.
- **Pivot X** _(advanced)_: The point the object turns and resizes around, measured from its middle (before scale). 0, 0, 0 = the middle. Changing it here moves Move X / Y / Z too, so the object stays where it is. Starts at 0. Goes from -20 to 20.
- **Pivot Y** _(advanced)_: Up is positive. A standing object turns on its feet with the pivot at its lowest point. Starts at 0. Goes from -20 to 20.
- **Pivot Z** _(advanced)_: Starts at 0. Goes from -20 to 20.
- **Catch shadows**: Catch light and shadows: the object is not drawn. Instead, shadows from other objects and light from fire in the same 3D Scene fall on it, as a darker or brighter layer over your footage. Use it on a Plane laid on the ground. A switch, off to start with.
- **Edge bevel**: 0 = perfectly sharp edges and corners. About 0.07 gives the slightly soft edge older versions had; 1 rounds the shape right off. Applies to cube, cylinder, cone, pyramid and octahedron. Starts at 0. Goes from 0 to 1.
- **Light azimuth** _(advanced)_: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Shininess** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Highlight focus** _(advanced)_: Starts at 32. Goes from 2 to 256.
- **Cel shading** _(advanced)_: Posterises the light into a few flat bands. Great for pixel art. A switch, off to start with.
- **Shading bands** _(advanced)_: Starts at 3. Goes from 2 to 8, whole numbers only.
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera with "Match the room's light"), use it instead of the light below. No effect with other cameras. A switch, on to start with.
- **Ground shadow** _(advanced)_: The object casts a shadow on an invisible floor under it. Over a photo or the AR camera it darkens the real floor. A switch, off to start with.
- **Shadow strength** _(advanced)_: 0 = no shadow, 1 = fully black. Starts at 0.6. Goes from 0 to 1.
- **Shadow softness** _(advanced)_: Sharp to very soft edge. Starts at 0.35. Goes from 0 to 1.
- **Ground height** _(advanced)_: 0 puts the floor at the lowest point of the object (in AR: on the surface you placed it on). Positive raises it, negative lowers it. Starts at 0. Goes from -10 to 10.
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

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Displace map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Material](../wires/material.md) _(optional)_: What the surface of a 3D object looks like (color, shine, texture).
- [Water](../wires/water.md) _(optional)_: A water surface: its level, waves and tint.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Depth](../wires/image.md): A picture (one frame of a picture or video).
- [Solid](../wires/sdf.md): A solid 3D shape made from math (it can be combined and carved).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Connect next

- [World AR Camera](world-ar.md)
- [3D Camera](camera.md)
- [Physics](physics.md)
- [3D Boolean](boolean-3d.md)
- [Transform 3D](transform-3d.md)

## See it working

These templates use it. Open one and press play.

- **Projector Camera: map a box** (template): Light a real box from its 3D model. Select the Projector Camera, tap 6 corners in Pick, switch to Aim and drag each cross onto the real corner.
- **Bead Ball** (template): A ball of shiny beads drops, bounces and wobbles like jelly. Change Stiffness on Bouncy jelly.
- **Explosion in your footage** (template): Drop in a clip you filmed while moving, press Track on Camera Tracker, and an explosion goes off on the floor of your shot, lighting it and throwing shadows.
