# Curves

_Color_

Master, red, green and blue curves, plus the colorist curves Hue vs Hue, Hue vs Sat, Hue vs Lum, Lum vs Sat and Sat vs Sat, all in one pass from small lookup textures.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Master, Red and Green in the panel until it looks right.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Master**: Input on the horizontal axis, output on the vertical one, on the values as stored (display-encoded). Master is applied to R, G and B first, then each channel curve. A curve you draw over the length of the loop.
- **Red**: A curve you draw over the length of the loop.
- **Green**: A curve you draw over the length of the loop.
- **Blue**: A curve you draw over the length of the loop.
- **Hue vs Hue**: The horizontal axis is the color wheel (0 = red, 1/6 yellow, 1/3 green, 1/2 cyan, 2/3 blue, 5/6 magenta) and wraps around: red is both ends. Vertical: 0.5 = no change. The full height is +/- 180 degrees of hue shift (done in OKLab, lightness constant). A curve you draw over the length of the loop.
- **Hue vs Sat**: The horizontal axis is the color wheel (0 = red, 1/6 yellow, 1/3 green, 1/2 cyan, 2/3 blue, 5/6 magenta) and wraps around: red is both ends. Vertical: 0.5 = no change. Saturation multiplier = 2 x value: 0 removes the color, 1 doubles it. A curve you draw over the length of the loop.
- **Hue vs Lum**: The horizontal axis is the color wheel (0 = red, 1/6 yellow, 1/3 green, 1/2 cyan, 2/3 blue, 5/6 magenta) and wraps around: red is both ends. Vertical: 0.5 = no change. Shifts OKLab lightness by up to +/- 0.5 for that hue. Grays are not affected. A curve you draw over the length of the loop.
- **Lum vs Sat**: Horizontal: OKLab lightness 0..1. Vertical: 0.5 = no change, saturation multiplier = 2 x value. A curve you draw over the length of the loop.
- **Sat vs Sat**: Horizontal: HSV saturation 0..1. Vertical: 0.5 = no change, saturation multiplier = 2 x value. Pull the right end down to tame the most saturated colors. A curve you draw over the length of the loop.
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

- [Color Correct](color-adjust.md)
- [Color Wheels](color-wheels.md)
- [Levels](levels.md)

## See it working

These templates use it. Open one and press play.

- **Grade a clip** (template): White balance, exposure, color wheels and curves in one frame called Grade. Nothing changes until you move a slider.
