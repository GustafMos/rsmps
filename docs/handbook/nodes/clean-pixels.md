# Pixel Cleanup

_Pixel Art_

The usual pixel-art clean-up after scaling a picture down: hard alpha (no half-transparent edge pixels), stray single pixels removed, one-pixel holes filled, the colors of leftover.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Hard alpha, Alpha cutoff and Fix edge colors in the panel until it looks right. Hard alpha: Every pixel becomes fully opaque or fully transparent at the cutoff below.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

The usual pixel-art clean-up after scaling a picture down: hard alpha (no half-transparent edge pixels), stray single pixels removed, one-pixel holes filled, the colors of leftover edge pixels taken from their solid neighbors, and optionally the corner pixels of one-pixel-wide lines trimmed. Works on the art grid.

## Settings

- **Hard alpha**: Every pixel becomes fully opaque or fully transparent at the cutoff below. A switch, on to start with.
- **Alpha cutoff**: Starts at 0.5. Goes from 0.01 to 1.
- **Fix edge colors**: A partly transparent edge pixel takes the average color of the solid pixels around it (removes dark or light halos). A switch, on to start with.
- **Remove strays**: A solid pixel with no solid pixel among its 8 neighbors. A switch, on to start with.
- **Fill 1 px holes**: An empty pixel whose 4 neighbors are all solid takes their most common color. A switch, on to start with.
- **Trim elbows**: For one-pixel lines: removes every other corner pixel of L-shaped steps so a line steps diagonally (pixel-perfect lines). Leave off for filled shapes. A switch, off to start with.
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

- [Pixel Outline](pixel-outline.md)
- [Palette Swap](palette-swap.md)
- [Pixel Upscale](pixel-upscale.md)
