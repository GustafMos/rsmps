# Hyperbolic Tiling

_Transform_

Tiles a disc with copies of the picture that shrink toward the rim and never reach it, like Escher’s Circle Limit prints.

## How to use

1. Wire a picture into Image.
2. Change Sides, Tiles per corner and Picture zoom in the panel until it looks right. Sides: Sides of every tile.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Sides**: Sides of every tile. Starts at 5. Goes from 3 to 12, whole numbers only.
- **Tiles per corner**: How many tiles meet at a corner. Raised by itself when the pair would not fit this curved space. Starts at 4. Goes from 3 to 12, whole numbers only.
- **Picture zoom**: How much of the picture one tile shows. Starts at 1. Goes from 0.2 to 6.
- **Disc size**: 1 fits the disc to the frame height. Above 1 goes into it. Starts at 0.98. Goes from 0.2 to 3.
- **Spin**: Steps of one tile side per loop (the disc looks the same after each). 0 = still. Starts at 1. Goes from -8 to 8, whole numbers only.
- **Drift**: The middle of the disc slides out toward the rim and back, once per loop. 0 = still. Starts at 0.3. Goes from 0 to 0.9.
- **Picture spin**: Whole turns of the picture inside every tile per loop. Starts at 0. Goes from -8 to 8, whole numbers only.
- **Outside the disc**: Choices: Black; Transparent; Mirrored disc. Starts as Black.
- **Tile edges**: Darkens the edges of the tiles. Starts at 0.2. Goes from 0 to 1.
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

- [Fractal Mirror](fractal-mirror.md)
- [Kaleidoscope Regions](kaleido-regions.md)
- [Kaleidoscope / Mirror](kaleidoscope.md)
