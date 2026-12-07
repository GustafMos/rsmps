# Mask Levels

_Mask_

Adjusts the contrast of a mask (black/white point, gamma) or turns it into a hard/soft threshold.

## How to use

1. Wire a mask into Mask.
2. Change Mode, Black point and White point in the panel until it does what you want.
3. Use the Mask output: wire it into the Mask socket of an effect to limit where it works.

## Needs to be wired

- **Mask** _(needed)_: Wire a mask here.

## Settings

- **Mode**: Choices: Levels; Threshold. Starts as Levels.
- **Black point**: Starts at 0. Goes from 0 to 1.
- **White point**: Starts at 1. Goes from 0 to 1.
- **Gamma**: Starts at 1. Goes from 0.1 to 4.
- **Threshold**: Starts at 0.5. Goes from 0 to 1.
- **Softness**: Starts at 0. Goes from 0 to 1.

## Wires in

- [Mask](../wires/mask.md) _(needed)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Gradient Mask](gradient-mask.md)
- [Key Luma](key-luma.md)
- [Feather Mask](mask-feather.md)
