# Set Alpha

_Composite_

Use a mask as the image transparency: white keeps the image, black makes it see-through.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Combine and Invert mask in the panel until it looks right.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Combine**: Choices: Multiply existing alpha; Replace existing alpha. Starts as Multiply existing alpha.
- **Invert mask**: A switch, off to start with.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Alpha to Mask](alpha-to-mask.md)
- [Cutout](cutout.md)
- [Image to Mask](image-to-mask.md)
