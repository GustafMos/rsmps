# Cutout

_Composite_

Applies a mask as the image alpha (alpha x mask), with optional edge shrink, feather and color decontamination of the fringe.

## How to use

1. Wire a picture into Image and a mask into Mask.
2. Change Invert mask, Shrink edge and Feather in the panel until it looks right.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.
- **Mask** _(needed)_: Wire a mask here.

## Settings

- **Invert mask**: A switch, off to start with.
- **Shrink edge**: Starts at 0 pixels. Goes from 0 to 50.
- **Feather**: Starts at 0 pixels. Goes from 0 to 50.
- **Decontaminate**: Replaces the color of semi-transparent edge pixels with color from the inside of the subject. Starts at 0.6. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(needed)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Alpha to Mask](alpha-to-mask.md)
- [Set Alpha](set-alpha.md)
- [Image to Mask](image-to-mask.md)
