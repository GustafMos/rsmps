# Texture Wave

_Generate_

Seamless stripes for materials: Bands, Rings, Wood figure or Marble veins. Color A is the body, Color B the lines.

## How to use

1. Pick a Kind: Wood figure for boards, Marble veins for stone.
2. Set Count (rings or veins across) and Distortion, then the two colors.
3. Wire the Image into a Material Color map. The lines run along the Material's Texture runs along.

## In more detail

Stripes that repeat without a seam, for materials: bands, rings, wood figure with pores, or marble veins. The stripes run left to right.

## Settings

- **Kind**: Choices: Bands; Rings; Wood figure; Marble veins. Starts as Wood figure.
- **Count**: Rings, bands or veins across the picture. Starts at 9. Goes from 1 to 128, whole numbers only.
- **Distortion**: Starts at 0.5. Goes from 0 to 1.
- **Detail**: Starts at 4. Goes from 1 to 8, whole numbers only.
- **Sharpness**: Soft waves to hard lines. Starts at 0.5. Goes from 0 to 1.
- **Pores**: The small dark dashes of open wood such as oak. Starts at 0.6. Goes from 0 to 1.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Evolution**: 0 = still. Per loop it is whole cycles, so it loops exactly; or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from 0 to 16, whole numbers only.
- **Color A**: A color, starting at #c2945c.
- **Color B**: A color, starting at #5c381c.
- **Resolution**: Square, whatever the canvas is. Choices: 512; 1024; 2048. Starts as 1024.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Texture Noise](texture-noise.md)
- [Texture Tiles](texture-tiles.md)
- [Gradient Map](gradient-map.md)
