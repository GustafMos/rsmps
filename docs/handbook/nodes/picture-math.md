# Image Math

_Color_

Combine two pictures, or a picture and a number, pixel by pixel.

## How to use

1. Wire a picture into A.
2. Wire a second picture into B, or leave B empty and set B value.
3. Pick the Operation. Difference shows where two pictures are not the same.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **A** _(needed)_: Wire a picture into A.

## In more detail

Combine two pictures, or a picture and a number, pixel by pixel: add, subtract, multiply, divide, difference, smaller, larger, power or average.

## Settings

- **Operation**: Choices: A + B; A − B; A × B; A ÷ B; Difference; Smaller of A, B; Larger of A, B; A ^ B; Average. Starts as A × B.
- **B value**: Used when nothing is wired into B. A × 1 leaves the picture as it is. Starts at 1. Goes from -16 to 16.
- **Affect alpha**: Off: the result keeps the see-through parts of A. A switch, off to start with.
- **Clamp**: A switch, on to start with.
- **Red**: A switch, on to start with.
- **Green**: A switch, on to start with.
- **Blue**: A switch, on to start with.
- **Alpha**: A switch, on to start with.
- **Brightness from**: 0 to 1 = everything. 0 to 0.3 = only the shadows. 0.7 to 1 = only the highlights. Starts at 0. Goes from 0 to 1.
- **Brightness to**: 0 to 1 = everything. 0 to 0.3 = only the shadows. Starts at 1. Goes from 0 to 1.
- **Softness**: How gently the edge of the brightness range fades. Starts at 0.05. Goes from 0 to 0.5.
- **Invert**: Flip what is affected: the brightness range and the mask. A switch, off to start with.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [A](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [B](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Merge](merge.md)
- [Image Compare](compare-pictures.md)
- [Channels](channels.md)
