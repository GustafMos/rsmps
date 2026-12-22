# Texture Weave

_Generate_

Seamless cloth: Plain, Twill (denim), Satin or Knit. Image is the height of the threads, Warp is white on the threads running down.

## How to use

1. Pick a Weave and the thread counts.
2. Wire Image into a Material Height map, with Sheen for soft cloth.
3. For two thread colors, use Warp as the mask between them into the Color map.

## In more detail

Cloth that repeats without a seam: plain, twill, satin or knit. Gives a height picture of the threads and a mask of the warp (or one side of a stitch).

## Settings

- **Weave**: Choices: Plain; Twill; Satin; Knit. Starts as Plain.
- **Threads across**: Rounded to whole repeats of the weave. Starts at 24. Goes from 2 to 256, whole numbers only.
- **Threads down**: Starts at 24. Goes from 2 to 256, whole numbers only.
- **Thread thickness**: Starts at 0.8. Goes from 0 to 1.
- **Fuzz**: Loose fibres. Starts at 0.35. Goes from 0 to 1.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Resolution**: Square, whatever the canvas is. Choices: 512; 1024; 2048. Starts as 1024.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Warp](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Texture Noise](texture-noise.md)
- [Gradient Map](gradient-map.md)
