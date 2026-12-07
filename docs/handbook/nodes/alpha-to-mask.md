# Alpha to Mask

_Composite_

Turn an image's transparency into a mask: opaque areas become white, see-through areas black.

## How to use

1. Wire a picture into Image.
2. Change Hard cutoff and Invert in the panel until it does what you want. Hard cutoff: 0 = keep soft edges. Above 0, anything more opaque than this becomes solid white, the rest black.
3. Use the Mask output: wire it into the Mask socket of an effect to limit where it works.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Hard cutoff**: 0 = keep soft edges. Above 0, anything more opaque than this becomes solid white, the rest black. Starts at 0. Goes from 0 to 1.
- **Invert**: A switch, off to start with.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Set Alpha](set-alpha.md)
- [Cutout](cutout.md)
- [Image to Mask](image-to-mask.md)
