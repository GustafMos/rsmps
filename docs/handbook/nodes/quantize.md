# Quantize

_Pixel Art_

Replaces every color with the nearest color of the wired palette. No dithering: hard, clean color steps.

## How to use

1. Wire a picture into Image.
2. You can also wire a color list into Palette and a mask into Mask (optional).
3. Change Palette, Pixel size and Match in in the panel until it looks right.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Replaces every color with the nearest color of the wired palette. No dithering: hard, clean color steps. Follows the pixel grid of a (masked) Pixelate; set Pixel size to work on chunky art pixels.

## Settings

- **Palette**: Used when none is connected. Used only when no palette is wired in. Wire a Palette node to use your own or an extracted one. Choices: PICO-8; Game Boy DMG; Sweetie 16; Endesga 32; DawnBringer 16; CGA 16; Grayscale 16; 1-bit Ink; Grayscale 4; Arne 16; Commodore 64. Starts as Sweetie 16.
- **Pixel size**: 0 = automatic: follow the incoming image (after a masked Pixelate the work happens on its pixel grid). Above 0 = work on a grid of this many px per art pixel, even on a full-resolution image. Chunky AND much faster, because the effect runs on the small grid and is scaled back up. Wire Pixelate's Pixel size in, or pick it under Same pixel size as..., to line effects up. Starts at 0 pixels. Goes from 0 to 256, whole numbers only.
- **Match in**: Choices: OKLab; Linear RGB; RGB. Starts as OKLab.
- **Strength**: 0 keeps the original colors, 1 snaps fully to the palette. Starts at 1. Goes from 0 to 1.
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
- [Palette](../wires/palette.md) _(optional)_: A list of colors.
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Palette Lock](palette-lock.md)
- [Batch Palette](batch-palette.md)
- [Dither](dither.md)

## See it working

These templates use it. Open one and press play.

- **Retro green plasma** (template): Scrolling noise in the four greens of a handheld, with scanlines. Loops exactly.
