# 3D Boolean

_Generate_

Cuts one 3D object out of another, joins them into one, or keeps only where they overlap. The result is drawn right here.

## How to use

1. Wire a 3D Object's Solid into Object (turn Solid on in that object's outputs), and the shape to cut with into Cut with / join (its Solid output).
2. Pick Cut out, Join or Keep overlap. Raise Round the seam to soften where they meet.
3. To move, turn or spin the whole result as one piece, press Move / spin the result as one (adds a Transform 3D).
4. The light and camera of the result are set on this node: wire a Camera into it here, not into the objects.

## Needs to be wired

- **Object** _(needed)_: Wire a 3D Object's Solid into Object.
- **Cut with / join** _(needed)_: Optional: the shape to cut with or join. Without it the object is just drawn as it is.

## In more detail

Cuts one 3D object out of another, joins two objects into one, or keeps only the part where they overlap. Wire the Solid output of two 3D Objects into it.

## Settings

- **Operation**: Cut out takes the second shape away from the object. Join makes one object of both. Keep overlap leaves only where they touch. Choices: Cut out; Join; Keep overlap. Starts as Cut out.
- **Round the seam**: 0 = sharp edge where the shapes meet. Higher rounds it off. Starts at 0. Goes from 0 to 3.
- **Move X**: Scene units (the object is about 2 wide). Wire a number here to move it. Starts at 0. Goes from -20 to 20.
- **Move Y**: Up is positive. Starts at 0. Goes from -20 to 20.
- **Move Z**: Away from the camera is positive. Starts at 0. Goes from -20 to 20.
- **Object scale**: Starts at 1. Goes from 0.01 to 20.
- **Frame X** _(advanced)_: Ignored when a Camera is wired in. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame Y** _(advanced)_: Position in the frame (built-in camera only). Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame size** _(advanced)_: Fraction of the frame’s shorter side. Ignored when a Camera is wired in. Starts at 0.6 of the picture size (0 to 1). Goes from 0.02 to 3.
- **Built-in camera** _(advanced)_: Choices: Perspective; Orthographic. Starts as Perspective.
- **Perspective** _(advanced)_: Higher = camera closer, stronger perspective. Starts at 30 degrees. Goes from 5 to 90.
- **Rotate X**: Turns the whole scene. Tilt. Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Y**: Turns the whole scene. Turn. Starts at 0 degrees. Goes from -360 to 360.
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
- **Ambient occlusion** _(advanced)_: Darkens creases and contact areas (5 extra distance reads per pixel). Starts at 0. Goes from 0 to 1.
- **Soft shadows** _(advanced)_: The object shadows itself. Costs about 20 extra steps per pixel. A switch, off to start with.
- **Quality** _(advanced)_: Draft marches at half resolution (about 4x faster). High traces 4 rays per pixel. During playback at a reduced proxy the frame is already smaller. Choices: Draft; Normal; High. Starts as Normal.
- **Anti-aliasing** _(advanced)_: Smooths jagged edges and shimmering surface detail. Edges only is cheap and always on. 2x and 4x shade several rays per pixel (slower). 4x when paused or export keeps playback fast and gives clean stills and files. Choices: Off; Edges only; 2x supersampling; 4x supersampling; 4x when paused or export. Starts as Edges only.

## Wires in

- [Object](../wires/sdf.md) _(needed)_: A solid 3D shape made from math (it can be combined and carved).
- [Cut with / join](../wires/sdf.md) _(optional)_: A solid 3D shape made from math (it can be combined and carved).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Material](../wires/material.md) _(optional)_: What the surface of a 3D object looks like (color, shine, texture).
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Depth](../wires/image.md): A picture (one frame of a picture or video).
- [Solid](../wires/sdf.md): A solid 3D shape made from math (it can be combined and carved).

## Connect next

- [3D Object](object-3d.md)
- [Transform 3D](transform-3d.md)
- [Twist 3D](twist-3d.md)
- [SDF Scene](sdf-scene.md)
- [Combine Shapes](combine-shapes.md)
