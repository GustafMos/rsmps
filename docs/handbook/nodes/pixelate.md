# Pixelate

_Pixel Art_

Turns the picture into big chunky pixels.

## How to use

1. Wire a picture or clip into Image. Choose how big the pixels are with Size mode (Block size is the easiest to picture).
2. To make other pixel effects (Mosaic, Halftone, Dot Screen, Dither...) use exactly the same pixel size, open them and pick this node under "Same pixel size as...", or wire this node's Pixel size output into their Pixel size.
3. Tick "Keep source size" if the picture should stay as big as it was.

## Needs to be wired

- **Image** _(needed)_: Wire the picture or clip you want to pixelate.

## In more detail

Turns the image into a real low-resolution pixel-art image (the output is the small art grid, so everything after it works in art pixels). Edge-aware mode keeps outlines on cell borders. With a Mask connected (or Mix below 1) only the masked part is pixelated and the frame KEEPS ITS SIZE: the art grid is scaled back up crisply over the original, and later Dither / Quantize nodes follow the same grid. Versus Mosaic: Pixelate changes the resolution of the image (or, masked, builds a true art grid); Mosaic only paints flat blocks on the full-resolution image and has no art grid.

## Settings

- **Keep source size**: Scale the art grid back up (crisp) to the size of the source, so the frame size is unchanged. Automatic when a Mask is connected or Mix is below 1. A switch, off to start with.
- **Size mode**: Choices: Fixed height; Fixed width; Short side; Block size. Starts as Fixed height.
- **Art pixels**: Number of art pixels along the chosen side. The same on every input resolution. Starts at 180. Goes from 2 to 4096, whole numbers only.
- **Block size**: Size of one art pixel. Follows the media scale, so mixed resolutions still match. Wire another Pixelate or Mosaic Pixel size in, or pick it under Same pixel size as..., to match it. Starts at 6 pixels. Goes from 1 to 256.
- **Pre-blur**: Blur before sampling, in art pixels. 0 = crisp. Raise for a soft, out-of-focus look. Starts at 0. Goes from 0 to 2.
- **Edge-aware**: A switch, on to start with.
- **Alignment**: How far a cell may slide to avoid cutting through an edge. Starts at 0.68. Goes from 0 to 1.
- **Edge sensitivity**: 0 = only the strongest edges, 1 = fine detail too. Starts at 0.52. Goes from 0 to 1.
- **Grid smoothing**: Smoothing passes on the cell shifts. More = a calmer, more regular grid. Starts at 2. Goes from 0 to 4, whole numbers only.
- **Dominant color**: 0 = average of the cell, 1 = the most common color in the cell (crisper). Starts at 0.85. Goes from 0 to 1.
- **Sharpen**: Starts at 0.15. Goes from 0 to 1.
- **Silhouette**: Choices: Crisp; Soft. Starts as Crisp.
- **Alpha threshold**: Crisp: a cell more covered than this is fully opaque (colored from its covered pixels only), otherwise fully transparent. Soft: coverage below this is dropped. Starts at 0.5. Goes from 0 to 1.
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

- [Mosaic](mosaic.md)
- [Dither](dither.md)
- [Halftone](halftone.md)

## See it working

These templates use it. Open one and press play.

- **Pixel art with dither** (template): A soft gradient turned into chunky pixels and a 16-color dither. Swap the generator for your picture.
- **Retro green plasma** (template): Scrolling noise in the four greens of a handheld, with scanlines. Loops exactly.
- **Pixel art on a CRT** (template): Your pixel art or clip, cleaned and shown on a curved arcade monitor.
