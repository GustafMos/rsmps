# Paint Mask

_Mask_

A mask painted with brush strokes (edited by the brush tool). Optionally grows the strokes over similar colors in the image.

## How to use

1. It already works on its own. To feed it, wire a picture into Image (size / grow guide).
2. Change Brush softness, Grow to edges and Color tolerance in the panel until it does what you want. Grow to edges: Needs an image. Expands the painted area over similar colors.
3. Use the Mask output: wire it into the Mask socket of an effect to limit where it works.

## Settings

- **Strokes**: [{ points: [[x,y]...] (0..1), radius (fraction of the short side), add: boolean }].
- **Brush softness**: Starts at 1 pixels. Goes from 0 to 200.
- **Grow to edges**: Needs an image. Expands the painted area over similar colors. A switch, off to start with.
- **Color tolerance**: Starts at 0.1. Goes from 0.01 to 0.5.
- **Max reach**: Starts at 150 pixels. Goes from 1 to 1500.
- **Invert**: A switch, off to start with.

## Wires in

- [Image (size / grow guide)](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Similar Color](color-range.md)
- [Gradient Mask](gradient-mask.md)
- [HSL Qualifier](hsl-qualifier.md)
