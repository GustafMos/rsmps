# Key Luma

_Mask_

Selects pixels whose brightness (or another channel) lies between a low and a high value, with soft edges.

## How to use

1. Wire a picture into Image.
2. Change Channel, Low and High in the panel until it does what you want.
3. Use the Mask output: wire it into the Mask socket of an effect to limit where it works.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Channel**: Choices: Luma; Lightness; Saturation; Red; Green; Blue. Starts as Luma.
- **Low**: Starts at 0.5. Goes from 0 to 1.
- **High**: Starts at 1. Goes from 0 to 1.
- **Softness**: Starts at 0.05. Goes from 0 to 0.5.
- **Invert**: A switch, off to start with.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [HSL Qualifier](hsl-qualifier.md)
- [Chroma Key](key-color.md)
- [Mask Levels](mask-levels.md)
