# SDF 3D

_Generate_

Build a 3D scene from up to 8 primitives (sphere, box, rounded box, torus, capsule, cylinder, cone, plane, octahedron, or an extruded picture or mask) combined with smooth blends, and.

## How to use

1. It already works on its own. To feed it, wire a picture into 2D shape.
2. Change Shape 1, Shape 2 and Shape 3 in the panel until it looks right.
3. Its outputs are Image and Depth: wire the ones you need into the nodes that use them.

## In more detail

Build a 3D scene from up to 8 primitives (sphere, box, rounded box, torus, capsule, cylinder, cone, plane, octahedron, or an extruded picture or mask) combined with smooth blends, and render it by sphere tracing in one fast pass. Blobs, metaballs, morphing, endless repeated worlds, twist, bend and noise. The shader is generated for exactly the shapes you use. For moving shapes separately, use an SDF Scene: the Convert to SDF Scene button in this node turns it into one.

## Settings

- **Shape 1**: Choices: Off; Sphere; Box; Rounded box; Torus; Capsule; Cylinder; Cone; Plane; Octahedron; 2D picture. Starts as Sphere.
- **Position X** _(advanced)_: Starts at -0.5. Goes from -10 to 10.
- **Position Y** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Position Z** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Rotate X** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Y** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Z** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Size** _(advanced)_: Radius (sphere, torus ring, capsule, cylinder, cone), half width (box), half long side (picture). Starts at 0.55. Goes from 0.01 to 10.
- **Size B** _(advanced)_: Half height (box, cylinder, cone, capsule), tube radius (torus), half depth (picture). Starts at 0.5. Goes from 0.01 to 10.
- **Size C** _(advanced)_: Half depth (box). Starts at 0.5. Goes from 0.01 to 10.
- **Color** _(advanced)_: Wire a picture to wrap it around the whole object like a Material color map (several pictures: the first one is used, and the other shapes' colors multiply it). A Material that has its own Color map wins. A color, starting at #4d8cff.
- **Shape 2**: Choices: Off; Sphere; Box; Rounded box; Torus; Capsule; Cylinder; Cone; Plane; Octahedron; 2D picture. Starts as Sphere.
- **Combine** _(advanced)_: How this shape combines with the shapes before it. Choices: Union; Subtract; Intersect. Starts as Union.
- **Smoothness** _(advanced)_: Blend radius with the shapes before. Colors blend too. Scaled by Gooeyness. Starts at 0.5. Goes from 0 to 3.
- **Position X** _(advanced)_: Starts at 0.55. Goes from -10 to 10.
- **Position Y** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Position Z** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Rotate X** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Y** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Z** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Size** _(advanced)_: Radius (sphere, torus ring, capsule, cylinder, cone), half width (box), half long side (picture). Starts at 0.5. Goes from 0.01 to 10.
- **Size B** _(advanced)_: Half height (box, cylinder, cone, capsule), tube radius (torus), half depth (picture). Starts at 0.5. Goes from 0.01 to 10.
- **Size C** _(advanced)_: Half depth (box). Starts at 0.5. Goes from 0.01 to 10.
- **Color** _(advanced)_: Wire a picture to wrap it around the whole object like a Material color map (several pictures: the first one is used, and the other shapes' colors multiply it). A Material that has its own Color map wins. A color, starting at #ff7399.
- **Shape 3**: Choices: Off; Sphere; Box; Rounded box; Torus; Capsule; Cylinder; Cone; Plane; Octahedron; 2D picture. Starts as Off.
- **Combine** _(advanced)_: How this shape combines with the shapes before it. Choices: Union; Subtract; Intersect. Starts as Union.
- **Smoothness** _(advanced)_: Blend radius with the shapes before. Colors blend too. Scaled by Gooeyness. Starts at 0.3. Goes from 0 to 3.
- **Position X** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Position Y** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Position Z** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Rotate X** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Y** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Z** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Size** _(advanced)_: Radius (sphere, torus ring, capsule, cylinder, cone), half width (box), half long side (picture). Starts at 0.5. Goes from 0.01 to 10.
- **Size B** _(advanced)_: Half height (box, cylinder, cone, capsule), tube radius (torus), half depth (picture). Starts at 0.5. Goes from 0.01 to 10.
- **Size C** _(advanced)_: Half depth (box). Starts at 0.5. Goes from 0.01 to 10.
- **Color** _(advanced)_: Wire a picture to wrap it around the whole object like a Material color map (several pictures: the first one is used, and the other shapes' colors multiply it). A Material that has its own Color map wins. A color, starting at #e6e6e6.
- **Shape 4**: Choices: Off; Sphere; Box; Rounded box; Torus; Capsule; Cylinder; Cone; Plane; Octahedron; 2D picture. Starts as Off.
- **Combine** _(advanced)_: How this shape combines with the shapes before it. Choices: Union; Subtract; Intersect. Starts as Union.
- **Smoothness** _(advanced)_: Blend radius with the shapes before. Colors blend too. Scaled by Gooeyness. Starts at 0.3. Goes from 0 to 3.
- **Position X** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Position Y** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Position Z** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Rotate X** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Y** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Z** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Size** _(advanced)_: Radius (sphere, torus ring, capsule, cylinder, cone), half width (box), half long side (picture). Starts at 0.5. Goes from 0.01 to 10.
- **Size B** _(advanced)_: Half height (box, cylinder, cone, capsule), tube radius (torus), half depth (picture). Starts at 0.5. Goes from 0.01 to 10.
- **Size C** _(advanced)_: Half depth (box). Starts at 0.5. Goes from 0.01 to 10.
- **Color** _(advanced)_: Wire a picture to wrap it around the whole object like a Material color map (several pictures: the first one is used, and the other shapes' colors multiply it). A Material that has its own Color map wins. A color, starting at #e6e6e6.
- **Shape 5**: Choices: Off; Sphere; Box; Rounded box; Torus; Capsule; Cylinder; Cone; Plane; Octahedron; 2D picture. Starts as Off.
- **Combine** _(advanced)_: How this shape combines with the shapes before it. Choices: Union; Subtract; Intersect. Starts as Union.
- **Smoothness** _(advanced)_: Blend radius with the shapes before. Colors blend too. Scaled by Gooeyness. Starts at 0.3. Goes from 0 to 3.
- **Position X** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Position Y** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Position Z** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Rotate X** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Y** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Z** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Size** _(advanced)_: Radius (sphere, torus ring, capsule, cylinder, cone), half width (box), half long side (picture). Starts at 0.5. Goes from 0.01 to 10.
- **Size B** _(advanced)_: Half height (box, cylinder, cone, capsule), tube radius (torus), half depth (picture). Starts at 0.5. Goes from 0.01 to 10.
- **Size C** _(advanced)_: Half depth (box). Starts at 0.5. Goes from 0.01 to 10.
- **Color** _(advanced)_: Wire a picture to wrap it around the whole object like a Material color map (several pictures: the first one is used, and the other shapes' colors multiply it). A Material that has its own Color map wins. A color, starting at #e6e6e6.
- **Shape 6**: Choices: Off; Sphere; Box; Rounded box; Torus; Capsule; Cylinder; Cone; Plane; Octahedron; 2D picture. Starts as Off.
- **Combine** _(advanced)_: How this shape combines with the shapes before it. Choices: Union; Subtract; Intersect. Starts as Union.
- **Smoothness** _(advanced)_: Blend radius with the shapes before. Colors blend too. Scaled by Gooeyness. Starts at 0.3. Goes from 0 to 3.
- **Position X** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Position Y** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Position Z** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Rotate X** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Y** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Z** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Size** _(advanced)_: Radius (sphere, torus ring, capsule, cylinder, cone), half width (box), half long side (picture). Starts at 0.5. Goes from 0.01 to 10.
- **Size B** _(advanced)_: Half height (box, cylinder, cone, capsule), tube radius (torus), half depth (picture). Starts at 0.5. Goes from 0.01 to 10.
- **Size C** _(advanced)_: Half depth (box). Starts at 0.5. Goes from 0.01 to 10.
- **Color** _(advanced)_: Wire a picture to wrap it around the whole object like a Material color map (several pictures: the first one is used, and the other shapes' colors multiply it). A Material that has its own Color map wins. A color, starting at #e6e6e6.
- **Shape 7**: Choices: Off; Sphere; Box; Rounded box; Torus; Capsule; Cylinder; Cone; Plane; Octahedron; 2D picture. Starts as Off.
- **Combine** _(advanced)_: How this shape combines with the shapes before it. Choices: Union; Subtract; Intersect. Starts as Union.
- **Smoothness** _(advanced)_: Blend radius with the shapes before. Colors blend too. Scaled by Gooeyness. Starts at 0.3. Goes from 0 to 3.
- **Position X** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Position Y** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Position Z** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Rotate X** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Y** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Z** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Size** _(advanced)_: Radius (sphere, torus ring, capsule, cylinder, cone), half width (box), half long side (picture). Starts at 0.5. Goes from 0.01 to 10.
- **Size B** _(advanced)_: Half height (box, cylinder, cone, capsule), tube radius (torus), half depth (picture). Starts at 0.5. Goes from 0.01 to 10.
- **Size C** _(advanced)_: Half depth (box). Starts at 0.5. Goes from 0.01 to 10.
- **Color** _(advanced)_: Wire a picture to wrap it around the whole object like a Material color map (several pictures: the first one is used, and the other shapes' colors multiply it). A Material that has its own Color map wins. A color, starting at #e6e6e6.
- **Shape 8**: Choices: Off; Sphere; Box; Rounded box; Torus; Capsule; Cylinder; Cone; Plane; Octahedron; 2D picture. Starts as Off.
- **Combine** _(advanced)_: How this shape combines with the shapes before it. Choices: Union; Subtract; Intersect. Starts as Union.
- **Smoothness** _(advanced)_: Blend radius with the shapes before. Colors blend too. Scaled by Gooeyness. Starts at 0.3. Goes from 0 to 3.
- **Position X** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Position Y** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Position Z** _(advanced)_: Starts at 0. Goes from -10 to 10.
- **Rotate X** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Y** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Z** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Size** _(advanced)_: Radius (sphere, torus ring, capsule, cylinder, cone), half width (box), half long side (picture). Starts at 0.5. Goes from 0.01 to 10.
- **Size B** _(advanced)_: Half height (box, cylinder, cone, capsule), tube radius (torus), half depth (picture). Starts at 0.5. Goes from 0.01 to 10.
- **Size C** _(advanced)_: Half depth (box). Starts at 0.5. Goes from 0.01 to 10.
- **Color** _(advanced)_: Wire a picture to wrap it around the whole object like a Material color map (several pictures: the first one is used, and the other shapes' colors multiply it). A Material that has its own Color map wins. A color, starting at #e6e6e6.
- **Gooeyness** _(advanced)_: Scales every smooth blend at once: 0 = hard edges, 1 = as set, higher = more liquid. Starts at 1. Goes from 0 to 4.
- **Morph 1 to 2** _(advanced)_: Shapes 1 and 2 become the two ends of a morph instead of two parts. A switch, off to start with.
- **Morph amount** _(advanced)_: A to B. Starts at 0.5. Goes from 0 to 1.
- **Shell thickness** _(advanced)_: Hollows the scene into a thin skin of this thickness. 0 = solid. Starts at 0. Goes from 0 to 1.
- **Repeat along X** _(advanced)_: Endless copies. Works while the camera moves through them. A switch, off to start with.
- **Repeat along Y** _(advanced)_: A switch, off to start with.
- **Repeat along Z** _(advanced)_: A switch, off to start with.
- **Repeat spacing** _(advanced)_: Starts at 3. Goes from 0.3 to 30.
- **Mirror X** _(advanced)_: A switch, off to start with.
- **Mirror Y** _(advanced)_: A switch, off to start with.
- **Mirror Z** _(advanced)_: A switch, off to start with.
- **Kaleidoscope** _(advanced)_: 0 or 1 = off. N copies around the vertical axis. Starts at 0. Goes from 0 to 16, whole numbers only.
- **2D shape from** _(advanced)_: Used by shapes set to "2D picture". Alpha for logos and cut-outs, brightness for masks. Choices: Alpha; Brightness. Starts as Alpha.
- **2D shape threshold** _(advanced)_: Starts at 0.5. Goes from 0 to 1.
- **Texture scale** _(advanced)_: Wire a Texture picture: it is mapped from three sides (triplanar). Starts at 0.5. Goes from 0.05 to 8.
- **Texture amount** _(advanced)_: Starts at 1. Goes from 0 to 1.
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
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera with "Match the room's light"), use it instead of the light below. No effect with other cameras. A switch, on to start with.
- **Ground shadow** _(advanced)_: The object casts a shadow on an invisible floor under it. Over a photo or the AR camera it darkens the real floor. A switch, off to start with.
- **Shadow strength** _(advanced)_: 0 = no shadow, 1 = fully black. Starts at 0.6. Goes from 0 to 1.
- **Shadow softness** _(advanced)_: Sharp to very soft edge. Starts at 0.35. Goes from 0 to 1.
- **Ground height** _(advanced)_: 0 puts the floor at the lowest point of the object (in AR: on the surface you placed it on). Positive raises it, negative lowers it. Starts at 0. Goes from -10 to 10.
- **Rim light** _(advanced)_: Light on the edges facing away from the viewer (a cheap matcap look). Starts at 0. Goes from 0 to 1.
- **Ambient occlusion** _(advanced)_: Darkens creases and contact areas (5 extra distance reads per pixel). Starts at 0.5. Goes from 0 to 1.
- **Soft shadows** _(advanced)_: The object shadows itself. Costs about 20 extra steps per pixel. A switch, off to start with.
- **Quality** _(advanced)_: Draft marches at half resolution (about 4x faster). High traces 4 rays per pixel. During playback at a reduced proxy the frame is already smaller. Choices: Draft; Normal; High. Starts as Normal.
- **Anti-aliasing** _(advanced)_: Smooths jagged edges and shimmering surface detail. Edges only is cheap and always on. 2x and 4x shade several rays per pixel (slower). 4x when paused or export keeps playback fast and gives clean stills and files. Choices: Off; Edges only; 2x supersampling; 4x supersampling; 4x when paused or export. Starts as Edges only.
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

- [2D shape](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Texture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Displace map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Material](../wires/material.md) _(optional)_: What the surface of a 3D object looks like (color, shine, texture).
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Depth](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Image to 3D](image-to-3d.md)
- [Mandelbulb](mandelbulb.md)
