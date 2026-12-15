# Color Match

_Color_

Gives a picture the overall brightness and colors of another picture, so two shots look like they belong together.

## How to use

1. Wire the picture to fix into Image.
2. Wire the picture to look like into Reference.
3. Use Amount to blend: 0 is the original, 1 is a full match.
4. Turn off Match brightness or Match color to take only one of the two.

## Needs to be wired

- **Image** _(needed)_: Wire the picture to fix into Image.
- **Reference** _(needed)_: Wire the picture to look like into Reference.

## In more detail

Make a picture look like another: it takes on the overall brightness and colors of the reference picture.

## Settings

- **Amount**: 0 keeps the picture as it is, 1 matches the reference fully. Starts at 1. Goes from 0 to 1.
- **Match brightness**: Make it as bright, and as contrasty, as the reference. A switch, on to start with.
- **Match color**: Give it the same overall tint and richness of color as the reference. A switch, on to start with.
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

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Reference](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Color Wheels](color-wheels.md)
- [White Balance](white-balance.md)
- [Image Math](picture-math.md)
