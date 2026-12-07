# Chroma Key

_Mask_

Chroma key: removes one chosen color (green screen, flat sprite background). Output is a matte, 1 = keep. For picking a range of hues, see HSL Qualifier or Similar Color.

## How to use

1. Wire a picture into Image.
2. Change Key color, Tolerance and Softness in the panel until it does what you want. Key color: Wire a picture of the empty backdrop (a clean plate) to compare each pixel with the picture at the same spot.
3. Use the Matte output: wire it into the Mask socket of an effect to limit where it works.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Key color**: Wire a picture of the empty backdrop (a clean plate) to compare each pixel with the picture at the same spot. A color, starting at #00b340.
- **Tolerance**: Distance in OKLab that is fully keyed out. Starts at 0.16. Goes from 0 to 1.
- **Softness**: Extra distance over which the matte fades in. Starts at 0.1. Goes from 0 to 1.
- **Brightness weight**: Lower values key shadows and highlights of the color too. Starts at 0.4. Goes from 0 to 1.
- **Invert key**: Select everything but the key color. A switch, off to start with.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Matte](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [HSL Qualifier](hsl-qualifier.md)
- [Despill](despill.md)
- [Subject Mask](subject-mask.md)
