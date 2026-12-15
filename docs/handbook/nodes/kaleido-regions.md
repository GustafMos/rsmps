# Kaleidoscope Regions

_Transform_

Cuts the picture into squares, hexagons, irregular cells or rings, and makes every region its own kaleidoscope. From a wall of identical jewels to a readable picture broken into facets.

## How to use

1. Wire a picture into Image.
2. Change Regions, Region size and Mirrors in the panel until it looks right. Region size: Share of the picture height.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Regions**: Choices: Squares; Hexagons; Irregular cells; Rings. Starts as Hexagons.
- **Region size**: Share of the picture height. Starts at 0.2. Goes from 0.02 to 1.
- **Mirrors**: Mirrored wedges inside every region. 0 = no kaleidoscope, the regions only turn. Starts at 6. Goes from 0 to 24, whole numbers only.
- **Each region shows**: Its own place keeps the picture readable. The same spot repeats one kaleidoscope everywhere. Choices: Its own place; The same spot. Starts as Its own place.
- **Spot**: Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1). Each goes from 0 to 1.
- **Zoom**: How much of the picture each region shows. Below 1 shows more. Starts at 1. Goes from 0.1 to 8.
- **Turn**: Starts at 0 degrees. Goes from -180 to 180.
- **Random turn**: Every region is turned by a different amount. Starts at 0. Goes from 0 to 1.
- **Spin**: Whole turns per loop. 0 = still. Starts at 1. Goes from -8 to 8, whole numbers only.
- **Counter-spin**: Neighbouring regions spin opposite ways. A switch, on to start with.
- **Dark edges**: Darkens every region toward its rim, like facets. Starts at 0.15. Goes from 0 to 1.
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
- [Hyperbolic Tiling](hyperbolic.md)
- [Kaleidoscope / Mirror](kaleidoscope.md)
