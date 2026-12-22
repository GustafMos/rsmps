# Make Tileable

_Pixel Art_

Makes a picture tile: opposite borders get to match, so repeating it shows no seam.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Method, Axis and Feather in the panel until it looks right. Axis: Horizontal makes the left and right borders match (a strip that repeats sideways).
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Makes a picture tile: opposite borders get to match, so repeating it shows no seam. Offset blend moves the picture by half its size and fades the original over it away from the borders (the classic method: the seam is hidden in a soft cross); Mirror reflects the picture so opposite borders are the same pixels; Edge match pulls each border toward the other over a width. Pixel art mode never makes a new color: the blend becomes an ordered-dither cross-over. Check the result with Array: grid 3 x 3, gap 0, output size Same as input.

## Settings

- **Method**: Choices: Offset blend; Mirror; Edge match. Starts as Offset blend.
- **Axis**: Horizontal makes the left and right borders match (a strip that repeats sideways). Choices: Both; Horizontal; Vertical. Starts as Both.
- **Feather**: How far from the borders the blend reaches, as a fraction of half the picture. Starts at 0.5. Goes from 0.05 to 1.
- **Width**: How far from each border the picture is pulled toward its opposite border. Starts at 8 pixels. Goes from 1 to 256.
- **Pixel art**: Never makes a new color: the cross-over is ordered dither instead of a fade. Automatic when the picture is on an art grid (after Pixelate). A switch, off to start with.
- **Pixel size**: 0 = automatic: follow the incoming image (after a masked Pixelate the work happens on its pixel grid). Above 0 = work on a grid of this many px per art pixel, even on a full-resolution image. Chunky AND much faster, because the effect runs on the small grid and is scaled back up. Wire Pixelate's Pixel size in, or pick it under Same pixel size as..., to line effects up. Starts at 0 pixels. Goes from 0 to 256, whole numbers only.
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

## Connect next

- [Autotile](autotile.md)
- [Pixel Outline](pixel-outline.md)
