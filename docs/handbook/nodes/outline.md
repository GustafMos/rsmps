# Outline

_Stylize_

Draws an outline around the opaque shape of a sprite, based on its alpha: outside, inside or centerd on the edge.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Thickness, Color and Position in the panel until it looks right.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Thickness**: Starts at 2 pixels. Goes from 0 to 60.
- **Color**: A color, starting at #000000.
- **Position**: Choices: Outside; Inside; Centerd on the edge. Starts as Outside.
- **Hard edge**: No anti-aliasing. A switch, off to start with.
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

- [Contour Lines](contour-lines.md)

## See it working

These templates use it. Open one and press play.

- **Sticker sheet** (template): Six drawn stickers with a white rim and a soft shadow on a plain page. Select Six stickers and draw another: it gets the same rim and shadow.
