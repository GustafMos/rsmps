# Grow / Shrink Mask

_Mask_

Expands (positive) or contracts (negative) a mask by a number of pixels. Round shape is an exact distance transform.

## How to use

1. Wire a mask into Mask.
2. Change Amount and Shape in the panel until it does what you want. Amount: Positive grows, negative shrinks.
3. Use the Mask output: wire it into the Mask socket of an effect to limit where it works.

## Needs to be wired

- **Mask** _(needed)_: Wire a mask here.

## Settings

- **Amount**: Positive grows, negative shrinks. Starts at 4 pixels. Goes from -300 to 300.
- **Shape**: Choices: Round; Square. Starts as Round.

## Wires in

- [Mask](../wires/mask.md) _(needed)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Gradient Mask](gradient-mask.md)
- [Feather Mask](mask-feather.md)
- [Invert Mask](mask-invert.md)
