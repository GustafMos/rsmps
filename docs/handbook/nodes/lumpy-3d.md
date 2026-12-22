# Noise Deform 3D

_Generate_

Pushes the surface of a 3D Model in and out in a random, natural way, so a perfect shape looks hand-made.

## How to use

1. Wire a 3D Model into this node. It works best on a model with many triangles: put Smooth 3D before it.
2. Raise Amount to make the lumps stronger. Lump size changes how wide they are.
3. Press the dice (change Seed) for a different pattern.
4. Set Animate above 0 to make the lumps move. It loops exactly.

## Needs to be wired

- **3D Model** _(needed)_: Wire a 3D Model in.

## In more detail

Makes a 3D Model lumpy and uneven, like hand-made clay or a potato. For 3D Models; for Solids use Displace 3D.

## Settings

- **Amount**: How far the surface moves, compared to the size of the model. 0 = untouched. Starts at 0.12. Goes from -0.5 to 0.5.
- **Lump size**: How wide a lump is, compared to the size of the model. Small = many fine lumps. Starts at 0.35. Goes from 0.02 to 2.
- **Seed**: Change it for a different pattern of lumps. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Animate**: How many times the lumps change and come back, per loop or per second. 0 = still. Starts at 0 cycles per loop, or per second (the unit button). Goes from -8 to 8, whole numbers only.
- **Detail** _(advanced)_: Layers of finer lumps on top of the big ones. Starts at 2. Goes from 1 to 5, whole numbers only.

## Wires in

- [3D Model](../wires/model.md) _(needed)_: A real 3D model made of meshes.

## Wires out

- [3D Model](../wires/model.md): A real 3D model made of meshes.
- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Subdivision](smooth-3d.md)
- [3D Modeler](modeler-3d.md)
- [3D Object](object-3d.md)
- [Displace 3D](bumpy-3d.md)

## See it working

These templates use it. Open one and press play.

- **Donut with sprinkles** (template): A lumpy dough ring with pink icing, sprinkles on top, a plate, soft studio light and a blurred background. Change the colors and counts.
