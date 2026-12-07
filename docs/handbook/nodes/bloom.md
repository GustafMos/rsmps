# Bloom

_Filter_

Makes bright areas glow by blurring them and adding the light back on top.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Threshold, Softness and Radius in the panel until it looks right. Threshold: Only areas brighter than this glow.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Threshold**: Only areas brighter than this glow. Starts at 0.65. Goes from 0 to 1.
- **Softness**: Starts at 0.2. Goes from 0 to 1.
- **Radius**: Starts at 24 pixels. Goes from 0 to 300.
- **Intensity**: Starts at 0.8. Goes from 0 to 4.
- **Glow color**: A color, starting at #ffffff.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Halation](halation.md)
- [Datamosh Span](datamosh.md)
- [Codec Datamosh](datamosh-real.md)

## See it working

These templates use it. Open one and press play.

- **Logo fall with Infinite Zoom** (template): A letter that keeps falling into its own hole. Type another letter, or put a logo with a hole in it in place of the text.
- **Feedback tunnel** (template): A spinning star fed back into itself: a color-shifting tunnel with a glow.
- **Kaleidoscope** (template): Six-fold mirror of a slowly turning color field. Loops exactly.
