# Texture Noise

_Generate_

A noise picture that repeats without a seam: soft, ridged, billow, cells, cracks or grain. For rust, leather, concrete, dirt and brush marks.

## How to use

1. It already works on its own. Pick a Kind and set Scale.
2. Stretch X or Stretch Y turns the spots into streaks: brush marks, wood fibres.
3. Wire the Image into a Material (Roughness, Height map or Color map), or into Mix Material as the Mix.

## In more detail

A noise picture that repeats without a seam, for materials: soft clouds, ridges, cells, cracks or fine grain. Square, at its own resolution.

## Settings

- **Kind**: Choices: Soft; Ridged; Billow; Cells; Cracks; Grain. Starts as Soft.
- **Scale**: How many cells across the picture. Starts at 6. Goes from 1 to 256, whole numbers only.
- **Stretch X**: Draws the pattern out sideways. Starts at 1. Goes from 1 to 64, whole numbers only.
- **Stretch Y**: Draws the pattern out downwards. Starts at 1. Goes from 1 to 64, whole numbers only.
- **Detail**: Starts at 5. Goes from 1 to 10, whole numbers only.
- **Roughness**: How strong the fine detail is. Starts at 0.5. Goes from 0 to 1.
- **Distortion**: The noise bends itself. Starts at 0. Goes from 0 to 1.
- **Contrast**: Starts at 1. Goes from 0 to 8.
- **Brightness**: Starts at 0. Goes from -1 to 1.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Evolution**: 0 = still. Per loop it is whole cycles, so it loops exactly; or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from 0 to 16, whole numbers only.
- **Color A**: A color, starting at #000000.
- **Color B**: A color, starting at #ffffff.
- **Resolution**: Square, whatever the canvas is. Choices: 512; 1024; 2048. Starts as 1024.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Texture Tiles](texture-tiles.md)
- [Texture Wave](texture-wave.md)
- [Gradient Map](gradient-map.md)
