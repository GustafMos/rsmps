# Similar Color

_Mask_

Selects pixels similar to one picked color using separate hue, saturation and value tolerances (a magic wand).

## How to use

1. Wire a picture into Image.
2. Change Color, Hue tolerance and Sat tolerance in the panel until it does what you want. Color: Wire a picture to compare each pixel with the picture at the same spot.
3. Use the Mask output: wire it into the Mask socket of an effect to limit where it works.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Selects pixels similar to one picked color using separate hue, saturation and value tolerances (a magic wand). For hard green-screen removal use Chroma Key; for explicit hue/saturation/lightness ranges use HSL Qualifier.

## Settings

- **Color**: Wire a picture to compare each pixel with the picture at the same spot. A color, starting at #e63333.
- **Hue tolerance**: Starts at 20 degrees. Goes from 0 to 180.
- **Sat tolerance**: Starts at 0.4. Goes from 0 to 1.
- **Value tolerance**: Starts at 0.5. Goes from 0 to 1.
- **Softness**: Fraction of each tolerance used as a soft falloff. Starts at 0.3. Goes from 0 to 1.
- **Invert**: A switch, off to start with.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [HSL Qualifier](hsl-qualifier.md)
- [Paint Mask](paint-mask.md)
