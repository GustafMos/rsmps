# Gradient Mask

_Mask_

A linear, radial or mirrored ramp between two points. Good for fades, vignettes and graduated filters.

## How to use

1. It already works on its own. To feed it, wire a picture into Size from.
2. Change Type, Start and End in the panel until it does what you want. Start: Gives value 0.
3. Use the Mask output: wire it into the Mask socket of an effect to limit where it works.

## Settings

- **Type**: Choices: Linear; Radial; Mirrored; Angular. Starts as Linear.
- **Start**: Gives value 0. Two numbers, starting at 0.5 and 0.2 of the picture size (0 to 1).
- **End**: Gives value 1. Two numbers, starting at 0.5 and 0.8 of the picture size (0 to 1).
- **Smooth ends**: A switch, off to start with.
- **Invert**: A switch, off to start with.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Shape Mask](shape-mask.md)
- [Feather Mask](mask-feather.md)
- [Grow / Shrink Mask](mask-grow.md)
