# Texture Tiles

_Generate_

Seamless tiles. Image is their height (tiles high, gaps low), Tiles is white on the tiles, Random is one grey per tile.

## How to use

1. Pick a Layout, then Columns, Rows and Gap.
2. Wire Image into a Material Height map.
3. For colors: Random into Gradient Map, then Merge it over the gap color with Tiles as the mask, into the Color map.

## In more detail

Tiles that repeat without a seam: brick, stacked, planks, herringbone, hexagon, roof tiles or cobbles. Gives a height picture, a mask of the tiles and a grey value per tile.

## Settings

- **Layout**: Choices: Brick; Stack; Planks; Herringbone; Hexagon; Roof tiles; Cobbles. Starts as Brick.
- **Columns**: Tiles across. Herringbone: how often the pattern repeats. Starts at 4. Goes from 1 to 64, whole numbers only.
- **Rows**: Starts at 8. Goes from 1 to 64, whole numbers only.
- **Brick length**: How many times as long as wide. Starts at 4. Goes from 2 to 8, whole numbers only.
- **Offset**: How far each row is pushed along. Starts at 0.5. Goes from 0 to 1.
- **Gap**: Starts at 0.08. Goes from 0 to 0.5.
- **Bevel**: How wide the sloped edge of a tile is. Starts at 0.12. Goes from 0 to 1.
- **Rounded corners**: Starts at 0.15. Goes from 0 to 1.
- **Chipped edges**: Starts at 0.2. Goes from 0 to 1.
- **Unevenness**: Tiles of different height and tilt, and rougher faces. Starts at 0.3. Goes from 0 to 1.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Resolution**: Square, whatever the canvas is. Choices: 512; 1024; 2048. Starts as 1024.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Tiles](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).
- [Random](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Texture Noise](texture-noise.md)
- [Gradient Map](gradient-map.md)
- [Normal Map](normal-map.md)

## See it working

These templates use it. Open one and press play.

- **Ivy on a wall** (template): Ivy creeping over a stone wall with a window. Animate Growth to watch it spread, or change the wall: the ivy finds its way over the new shape.
