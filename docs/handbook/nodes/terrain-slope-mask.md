# Slope Mask

_Terrain_

Marks the steep parts of the land in white (or, with other numbers, the flat parts).

## How to use

1. Wire a terrain into Terrain. The viewer shows the mask from above.
2. From and To choose which slopes turn white, in degrees: 0° is flat, 90° is a sheer wall.
3. Wire Mask into Combine Terrains’ Where, or into the Mask of any picture effect.

## Needs to be wired

- **Terrain** _(needed)_: The land to measure.

## In more detail

A mask of how steep the land is: white on cliffs and rock faces, or on flat ground. Use it in Combine Terrains or as the mask of any effect.

## Settings

- **From**: Gentlest slope that is white. 0° = flat. Starts at 35 degrees. Goes from 0 to 90.
- **To**: Steepest slope that is white. 90° = a sheer wall. Starts at 90 degrees. Goes from 0 to 90.
- **Softness**: How gently the white fades out at the edges. Starts at 5 degrees. Goes from 0 to 30.

## Wires in

- [Terrain](../wires/terrain.md) _(needed)_: A landscape height map.

## Wires out

- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Height Mask](terrain-height-mask.md)
- [Combine Terrains](terrain-combine.md)
