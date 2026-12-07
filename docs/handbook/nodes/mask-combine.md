# Combine Masks

_Mask_

Adds, subtracts or intersects two masks. B is resampled to the size of A.

## How to use

1. Wire a mask into A.
2. You can also wire a mask into B (optional).
3. Change Operation in the panel until it does what you want.
4. Use the Mask output: wire it into the Mask socket of an effect to limit where it works.

## Needs to be wired

- **A** _(needed)_: Wire a mask here.

## Settings

- **Operation**: Choices: Union; Add; Subtract; Intersect; Multiply; Difference. Starts as Union.

## Wires in

- [A](../wires/mask.md) _(needed)_: A black and white picture that says where an effect applies (white = yes).
- [B](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [AI Mask](ai-mask.md)
- [Gradient Mask](gradient-mask.md)
- [Feather Mask](mask-feather.md)
- [Grow / Shrink Mask](mask-grow.md)
