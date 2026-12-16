# Palette Swap

_Pixel Art_

Remaps an image from one palette to another by color index. Handy for sprite recolors and day/night variants.

## How to use

1. Wire a picture into Image, a color list into From and a color list into To.
2. You can also wire a mask into Mask (optional).
3. Change Match in, Tolerance and Mix in the panel until it looks right. Tolerance: Pixels farther than this from every "From" color are left alone. 1 remaps everything.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.
- **From** _(needed)_: Wire a color list here.
- **To** _(needed)_: Wire a color list here.

## Settings

- **Match in**: Choices: OKLab; Linear RGB; RGB. Starts as OKLab.
- **Tolerance**: Pixels farther than this from every "From" color are left alone. 1 remaps everything. Starts at 1. Goes from 0 to 1.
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
- [From](../wires/palette.md) _(needed)_: A list of colors.
- [To](../wires/palette.md) _(needed)_: A list of colors.
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Batch Palette](batch-palette.md)
- [Pixel Cleanup](clean-pixels.md)
- [Dither](dither.md)
