# Pixel Outline

_Pixel Art_

A hard pixel outline around the alpha silhouette of a sprite: outside, inside or both, 4- or 8-connected (corners), a fixed color, a darkened copy of the neighboring color (selective.

## How to use

1. Wire a picture into Image.
2. You can also wire a color list to snap the outline to those colors, and a mask into Mask (optional).
3. Change Position, Width and Corners in the panel until it looks good. Width: In art pixels.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

A hard pixel outline around the alpha silhouette of a sprite: outside, inside or both, 4- or 8-connected (corners), a fixed color, a darkened copy of the neighboring color (selective outline) or the nearest palette color, only on chosen sides (a drop-shadow style edge), with an optional second outline. Works on the art grid, one art pixel at a time. For a smooth, anti-aliased stroke use Sprite Outline.

## Settings

- **Position**: Choices: Outside; Inside; Both. Starts as Outside.
- **Width**: In art pixels. Starts at 1 pixels. Goes from 1 to 16, whole numbers only.
- **Corners**: 8-connected also outlines diagonal neighbors, so corners are filled. 4-connected leaves the corner pixel out (a rounder, thinner look). Choices: 4-connected; 8-connected. Starts as 8-connected.
- **Color from**: Darker neighbor: each outline pixel takes the color of the sprite pixel it touches, darkened (selective outline). Palette: that darkened color, snapped to the wired palette (or the built-in one below). Choices: One color; Darker neighbor; Palette. Starts as One color.
- **Color**: A color, starting at #0d081a.
- **Darken** _(advanced)_: Starts at 0.55. Goes from 0 to 1.
- **Palette** _(advanced)_: Used when no palette is wired. Choices: PICO-8; Game Boy DMG; Sweetie 16; Endesga 32; DawnBringer 16; CGA 16; Grayscale 16; 1-bit Ink; Grayscale 4; Arne 16; Commodore 64. Starts as PICO-8.
- **Opacity**: Starts at 1. Goes from 0 to 1.
- **Top** _(advanced)_: Outline pixels above the sprite. A switch, on to start with.
- **Bottom** _(advanced)_: A switch, on to start with.
- **Left** _(advanced)_: A switch, on to start with.
- **Right** _(advanced)_: Only Bottom and Right on gives a drop-shadow style edge. A switch, on to start with.
- **Second outline**: A switch, off to start with.
- **Second color**: A color, starting at #ffffff.
- **Second width**: Starts at 1 pixels. Goes from 1 to 16, whole numbers only.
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

- [Pixel Cleanup](clean-pixels.md)
- [Autotile](autotile.md)
- [Make Tileable](make-seamless.md)
