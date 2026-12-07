# Reaction Diffusion

_Generate_

Living patterns like leopard spots, zebra stripes, coral and fingerprints, slowly morphing. Wire a picture in and the pattern grows along its shapes.

## How to use

1. It already works on its own. To feed it, wire a picture into Grow from.
2. Change Pattern size %, Spots to maze and Rounds in the panel until it looks right. Pattern size %: Width of one spot or stripe, percent of the picture width.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Settings

- **Pattern size %**: Width of one spot or stripe, percent of the picture width. Starts at 3. Goes from 0.5 to 20.
- **Spots to maze**: Below 0: separate spots. Around 0: a maze of stripes. Above 0: holes in a solid. Starts at 0. Goes from -1 to 1.
- **Rounds**: More rounds make the pattern more even and more its own; fewer keep more of the start. Starts at 5. Goes from 1 to 10, whole numbers only.
- **Flow**: How far the pattern morphs during one loop. 0 = frozen. Starts at 0.6. Goes from 0 to 4.
- **Follow picture**: With a picture wired in: how much its light and dark steer the pattern. Starts at 0.6. Goes from 0 to 1.
- **Color A**: A color, starting at #0a081a.
- **Color B**: A color, starting at #fad966.
- **Edge color**: A color, starting at #e63366.
- **Edge width**: Starts at 0.3. Goes from 0 to 1.
- **Softness**: Starts at 0.15. Goes from 0.01 to 1.
- **Seed**: Starts at 1. Goes from 0 to 999, whole numbers only.

## Wires in

- [Grow from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Fractal](fractal.md)
- [Mandelbulb](mandelbulb.md)
- [Pattern](pattern.md)
