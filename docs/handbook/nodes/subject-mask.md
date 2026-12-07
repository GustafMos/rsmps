# Subject Mask

_Mask_

Finds the main subject automatically by learning the background colors from the image border, refining the result with the subject colors and snapping the edge to the image.

## How to use

1. Wire a picture into Image.
2. Change Sensitivity, Center bias and Remove islands in the panel until it does what you want. Sensitivity: Higher separates colors that are closer to the background.
3. Use the Subject output: wire it into the Mask socket of an effect to limit where it works.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Finds the main subject automatically by learning the background colors from the image border, refining the result with the subject colors and snapping the edge to the image. Output: mask (1 = subject). To choose the subject yourself, use AI Mask.

## Settings

- **Sensitivity**: Higher separates colors that are closer to the background. Starts at 0.65. Goes from 0 to 1.
- **Center bias**: Favor the middle of the frame over the edges. Starts at 0.25. Goes from 0 to 1.
- **Remove islands**: Drops separate regions smaller than this share of the main one. Starts at 0.4. Goes from 0 to 1.
- **Keep**: Choices: Main + nearby; Largest region only; All large regions. Starts as Main + nearby.
- **Fill holes**: Fills enclosed background-colored pockets inside the subject (highlights, eyes). Starts at 0.5. Goes from 0 to 1.
- **Edge snap**: How strongly the edge follows color edges in the full-resolution image. Starts at 0.6. Goes from 0 to 1.
- **Edge softness**: Starts at 0.5 pixels. Goes from 0 to 100.
- **Invert**: A switch, off to start with.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Subject](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Chroma Key](key-color.md)
- [Gradient Mask](gradient-mask.md)
- [HSL Qualifier](hsl-qualifier.md)
