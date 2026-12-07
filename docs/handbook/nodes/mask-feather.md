# Feather Mask

_Mask_

Softens the edge of a mask with a gaussian blur.

## How to use

1. Wire a mask into Mask.
2. Change Radius in the panel until it does what you want.
3. Use the Mask output: wire it into the Mask socket of an effect to limit where it works.

## Needs to be wired

- **Mask** _(needed)_: Wire a mask here.

## Settings

- **Radius**: Starts at 8 pixels. Goes from 0 to 400.

## Wires in

- [Mask](../wires/mask.md) _(needed)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Gradient Mask](gradient-mask.md)
- [Grow / Shrink Mask](mask-grow.md)
- [Invert Mask](mask-invert.md)
