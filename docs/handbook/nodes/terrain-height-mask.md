# Height Mask

_Terrain_

Marks the parts of the land that are high (or low) in white, the rest in black.

## How to use

1. Wire a terrain into Terrain. The viewer shows the mask from above.
2. From and To choose the band of heights that turns white; Softness fades its edges.
3. Wire Mask into Combine Terrains’ Where, or into the Mask of any picture effect.

## Needs to be wired

- **Terrain** _(needed)_: The land to measure.

## In more detail

A mask of the land between two heights: white on the high tops, or on the valley floors. Use it in Combine Terrains or as the mask of any effect.

## Settings

- **From**: Lowest height that is white. 0 = the lowest ground, 1 = the tallest peaks. Starts at 0.6. Goes from -0.5 to 1.5.
- **To**: Highest height that is white. Starts at 1.5. Goes from -0.5 to 1.5.
- **Softness**: How gently the white fades out at the edges. Starts at 0.1. Goes from 0 to 0.5.

## Wires in

- [Terrain](../wires/terrain.md) _(needed)_: A landscape height map.

## Wires out

- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Slope Mask](terrain-slope-mask.md)
- [Combine Terrains](terrain-combine.md)
