# Rock

_Environment_

Makes a rock for you and draws it on a see-through background. Pick a Kind, change the Seed to get a different stone of the same kind.

## How to use

1. Add Rock: a grey boulder shows straight away. There is nothing to wire.
2. Pick a Kind (Boulder, Pebble, Flat slab, Standing stone, Sharp shard) and try other Seeds until you like the shape.
3. Roughness bumps the surface. Sharp edges turns a smooth, worn stone into one with many flat cut faces. Moss grows green on top. Wire a picture of rock into Rock color to cover the stone with it.
4. Set Variants to 5 to make five different rocks in one 3D Model: wire it to a 3D Scene or a scatter node and every copy picks one of them.

## In more detail

A rock or stone, made for you: a boulder, pebble, flat slab, standing stone or sharp shard. It looks right the moment you add it. Wire a picture into Rock color to wrap it on the stone. Give the 3D Model output to a 3D Scene, or to a node that scatters copies.

## Settings

- **Kind**: The sort of stone. It sets the proportions; the other settings fine-tune it. Choices: Boulder; Pebble; Flat slab; Standing stone; Sharp shard. Starts as Boulder.
- **Seed**: Another number gives another stone of the same kind. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Size**: How long the longest side of the rock is, in metres. Starts at 1. Goes from 0.05 to 20.
- **Roughness**: 0 = smooth like a river stone. 1 = very bumpy. Starts at 0.5. Goes from 0 to 1.
- **Sharp edges**: 0 = smooth and worn. 1 = many flat, sharp-edged cut faces. Starts at 0.5. Goes from 0 to 1.
- **Rock color**: Wire a picture of rock into this to cover the stone with it. Without one the rock is this plain colour. A color, starting at #807d78.
- **Moss**: 0 = bare rock. Higher grows green moss on the top of the stone. Starts at 0. Goes from 0 to 1.
- **Variants**: How many different rocks to make. The 3D Model output holds all of them; a scatter node picks one for each copy. Starts at 1. Goes from 1 to 12, whole numbers only.
- **Moss color** _(advanced)_: A color, starting at #4d6629.
- **Color variation** _(advanced)_: Patchy light and dark areas on the stone. Starts at 0.5. Goes from 0 to 1.
- **Flat faces** _(advanced)_: Show every little face with its own flat shade, like a low-poly stone. A switch, off to start with.
- **Detail** _(advanced)_: More detail = a rounder, finer surface but more triangles. Use Low on a phone. Choices: Low; Normal; High. Starts as Normal.
- **Stretch wide** _(advanced)_: Makes the rock wider or thinner than its kind. Starts at 1. Goes from 0.2 to 4.
- **Stretch tall** _(advanced)_: Starts at 1. Goes from 0.2 to 4.
- **Stretch deep** _(advanced)_: Starts at 1. Goes from 0.2 to 4.
- **Light azimuth** _(advanced)_: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Shininess** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Highlight focus** _(advanced)_: Starts at 32. Goes from 2 to 256.
- **Cel shading** _(advanced)_: Posterises the light into a few flat bands. Great for pixel art. A switch, off to start with.
- **Shading bands** _(advanced)_: Starts at 3. Goes from 2 to 8, whole numbers only.
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera with "Match the room's light"), use it instead of the light below. No effect with other cameras. A switch, on to start with.
- **Ground shadow** _(advanced)_: The object casts a shadow on an invisible floor under it. Over a photo or the AR camera it darkens the real floor. A switch, on to start with.
- **Shadow strength** _(advanced)_: 0 = no shadow, 1 = fully black. Starts at 0.6. Goes from 0 to 1.
- **Shadow softness** _(advanced)_: Sharp to very soft edge. Starts at 0.35. Goes from 0 to 1.
- **Ground height** _(advanced)_: 0 puts the floor at the lowest point of the object (in AR: on the surface you placed it on). Positive raises it, negative lowers it. Starts at 0. Goes from -10 to 10.
- **Built-in camera** _(advanced)_: Choices: Perspective; Orthographic. Starts as Perspective.
- **Perspective** _(advanced)_: Starts at 30 degrees. Goes from 5 to 90.
- **Frame X** _(advanced)_: Ignored when a Camera is wired in. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame Y** _(advanced)_: Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame size** _(advanced)_: Fraction of the frame's shorter side. Ignored when a Camera is wired in. Starts at 1 of the picture size (0 to 1). Goes from 0.02 to 3.
- **View turn** _(advanced)_: Walk around the rock. Ignored when a Camera is wired in. Starts at -25 degrees. Goes from -180 to 180.
- **View height** _(advanced)_: Look from higher up or lower down. Ignored when a Camera is wired in. Starts at 18 degrees. Goes from -80 to 85.

## Wires in

- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Connect next

- [3D Scene](scene-3d.md)
- [3D Camera](camera.md)
- [3D Object](object-3d.md)

## See it working

These templates use it. Open one and press play.

- **Mountain from a model** (template): A rock is pressed into rolling hills like a stamp, then rain weathers it into a mountain. Swap the Rock for any 3D shape, or move and size it on Terrain Stamp.
