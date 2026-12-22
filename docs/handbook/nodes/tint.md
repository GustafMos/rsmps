# Tint

_Color_

Washes the image toward a chosen color while keeping its detail, optionally keeping the original brightness (sepia, cyanotype, night look).

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Color, Amount and Keep brightness in the panel until it looks right.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Washes the image toward a chosen color while keeping its detail, optionally keeping the original brightness (sepia, cyanotype, night look). To replace colors outright (a black logo to white, one color for another) use Recolor.

## Settings

- **Color**: A color, starting at #f2a659.
- **Amount**: Starts at 0.6. Goes from 0 to 1.
- **Keep brightness**: A switch, on to start with.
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
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Recolor](recolor.md)
- [White Balance](white-balance.md)
