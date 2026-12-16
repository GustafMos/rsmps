# Recolor

_Color_

Replaces colors outright. Fill turns everything into one color and keeps the shape (a black logo becomes white).

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Mode, Color and Ink becomes in the panel until it looks right. Color: Every pixel takes this color; the picture’s own transparency is kept. Wire a picture to paint it pixel by pixel.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Replaces colors outright. Fill turns everything into one color and keeps the shape (a black logo becomes white). Ink is for artwork without transparency: it treats the paper color as background and recolors the ink. Swap replaces one picked color by another. Duotone maps dark to one color and light to another.

## Settings

- **Mode**: Choices: Fill; Ink on paper; Swap color; Duotone. Starts as Fill.
- **Color**: Every pixel takes this color; the picture’s own transparency is kept. Wire a picture to paint it pixel by pixel. A color, starting at #ffffff.
- **Ink becomes**: The color the drawn parts (everything that is not paper) are painted with. A color, starting at #ffffff.
- **Paper color**: The background color of the artwork (usually white). A color, starting at #ffffff.
- **Clear paper**: The paper becomes transparent. A switch, on to start with.
- **Paper becomes** _(advanced)_: A color, starting at #000000.
- **Paper tolerance** _(advanced)_: How far from the paper color still counts as pure paper (0..1). Starts at 0.05. Goes from 0 to 1.
- **Edge softness** _(advanced)_: Width of the ramp from paper to ink. High keeps anti-aliased edges smooth; low makes a hard cut-out. Starts at 0.9. Goes from 0.01 to 1.
- **Replace this color**: Wire a picture to look for a different color at every pixel. Less opacity makes the search weaker. A color, starting at #000000.
- **With this color**: A color, starting at #ffffff.
- **Tolerance**: How different from the picked color a pixel may be and still be replaced fully. Starts at 0.15. Goes from 0 to 1.
- **Softness**: Extra range over which the replacement fades out. Starts at 0.1. Goes from 0 to 1.
- **Shadow color**: A color, starting at #0d0d33.
- **Highlight color**: A color, starting at #ffe6b3.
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

- [Gradient Map](gradient-map.md)
- [Tint](tint.md)
- [White Balance](white-balance.md)
