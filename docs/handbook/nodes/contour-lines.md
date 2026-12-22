# Contour Lines

_Stylize_

Draws iso-lines like a topographic map: a line wherever the brightness (or a soft glow around the subject) crosses an evenly spaced level.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Lines follow, Smooth the field and Subject threshold in the panel until it looks right. Subject threshold: Brightness that counts as "subject" when the picture has no transparency.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Draws iso-lines like a topographic map: a line wherever the brightness (or a soft glow around the subject) crosses an evenly spaced level. Add a little wobble for the wavy rings that radiate out of a shape.

## Settings

- **Lines follow**: Choices: Brightness; Glow rings. Starts as Brightness.
- **Smooth the field**: Starts at 3 pixels. Goes from 0 to 100.
- **Ring reach** _(advanced)_: How far the rings radiate from the subject. Starts at 60 pixels. Goes from 2 to 400.
- **Subject threshold**: Brightness that counts as "subject" when the picture has no transparency. Starts at 0.5. Goes from 0 to 1.
- **Number of levels**: Starts at 12. Goes from 1 to 200, whole numbers only.
- **Line thickness**: Starts at 1.6 pixels. Goes from 0.3 to 30.
- **Level offset**: Starts at 0. Goes from 0 to 1.
- **Lines travel**: Level spacings the lines move: per loop (whole) or per second. 0 = still. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Wobble** _(advanced)_: Starts at 0 pixels. Goes from 0 to 100.
- **Wobble size** _(advanced)_: Starts at 60 pixels. Goes from 4 to 600.
- **Wobble evolution** _(advanced)_: 0 = frozen wobble. Starts at 0. Goes from 0 to 8.
- **Line color from**: Choices: The color below; The picture. Starts as The color below.
- **Line color**: A color, starting at #66ffe6.
- **Background**: A color, starting at #000000.
- **Show picture**: Starts at 0.2. Goes from 0 to 1.
- **Seed** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.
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

- [Outline](outline.md)
- [Chroma Smear](chroma-smear.md)
- [Scanlines](scanlines.md)
