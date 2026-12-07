# Combine Terrains

_Terrain_

Joins two pieces of land into one, for example a volcano standing in rolling hills.

## How to use

1. Wire the main land into Base and the land to add into Add.
2. Pick how they join: Add on top, Highest wins, Lowest wins, Blend, Dig out or Multiply. Amount sets how much of the second one shows.
3. Optional: wire a mask (Height Mask, Slope Mask or any mask) into Where to use the second land only in the white parts.

## Needs to be wired

- **Base** _(needed)_: The main land.
- **Add** _(needed)_: The land to join onto it.

## In more detail

Puts two terrains together: one on top of the other, the higher of the two, a blend, or one dug out of the other. A mask can limit where the second one goes.

## Settings

- **Join**: Choices: Add on top; Highest wins; Lowest wins; Blend; Dig out; Multiply. Starts as Add on top.
- **Amount**: How strong the second land is. In Blend: 0 = only Base, 1 = only Add. Starts at 0.5. Goes from 0 to 2.

## Wires in

- [Base](../wires/terrain.md) _(needed)_: A landscape height map.
- [Add](../wires/terrain.md) _(needed)_: A landscape height map.
- [Where](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Terrain](../wires/terrain.md): A landscape height map.
- [Preview](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Terrain Shape](terrain-shape.md)
- [Height Mask](terrain-height-mask.md)
- [Terrain 3D](terrain-3d.md)
