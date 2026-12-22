# Mosaic

_Pixel Art_

Paints the picture as flat colored blocks, like a censor mosaic. The picture keeps its size.

## How to use

1. Wire a picture or clip into Image. Change Block size to make the blocks bigger or smaller.
2. To make other pixel effects (Pixelate, Halftone, Dot Screen, Dither...) use exactly the same size, pick this node under "Same pixel size as..." in their settings, or wire this node's Pixel size output into their Pixel size.

## Needs to be wired

- **Image** _(needed)_: Wire the picture or clip you want to cover with blocks.

## In more detail

Paints flat blocks on the image and keeps its size and resolution (no art grid; use Pixelate for a real low-resolution pixel-art image). Each block becomes one flat color.

## Settings

- **Block size**: Size of one block. Scales with the media. Wire another node's Pixel size in, or pick it under Same pixel size as..., to make them match. With On the pixel grid off it is rounded to whole texels. Starts at 8 pixels. Goes from 1 to 256.
- **On the pixel grid**: On: the block size is used exactly, even with a fraction, so the blocks sit edge to edge on the same pixel grid as Pixelate. Off: rounded to whole texels, as before. A switch, off to start with.
- **Color**: Choices: Average of block; Center sample. Starts as Average of block.
- **Red**: A switch, on to start with.
- **Green**: A switch, on to start with.
- **Blue**: A switch, on to start with.
- **Alpha**: A switch, on to start with.
- **Brightness from**: 0 to 1 = everything. 0 to 0.3 = only the shadows. 0.7 to 1 = only the highlights. Starts at 0. Goes from 0 to 1.
- **Brightness to**: 0 to 1 = everything. 0 to 0.3 = only the shadows. Starts at 1. Goes from 0 to 1.
- **Softness**: How gently the edge of the brightness range fades. Starts at 0.05. Goes from 0 to 0.5.
- **Invert**: Flip what is affected: the brightness range and the mask. A switch, off to start with.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Pixel size](../wires/number.md): A single number.

## Connect next

- [Pixelate](pixelate.md)
- [Halftone](halftone.md)
- [Dot Screen](dot-screen.md)

## See it working

These templates use it. Open one and press play.

- **Glow Blobs** (template): Your clip melted into soft bright cyan shapes on near-black, with a strong blue glow, fine scan lines and a thin frame. Change Blob size to taste.
