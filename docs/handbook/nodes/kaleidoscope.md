# Kaleidoscope

_Transform_

Folds a picture into mirrored wedges (kaleidoscope), mirrored tiles, a polar warp (the picture wrapped around a point) or a log-polar spiral tunnel (the picture repeating inwards.

## How to use

1. Wire a picture into Image.
2. Change Mode, Segments and Center in the panel until it looks right. Segments: Kaleidoscope: wedges around the center. Log-polar: spiral arms.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Folds a picture into mirrored wedges (kaleidoscope), mirrored tiles, a polar warp (the picture wrapped around a point) or a log-polar spiral tunnel (the picture repeating inwards forever, the spiral version of the infinite fall). Spins and falls in perfect loops.

## Settings

- **Mode**: Choices: Kaleidoscope; Mirror tiles; Polar; Log-polar tunnel. Starts as Kaleidoscope.
- **Segments**: Kaleidoscope: wedges around the center. Log-polar: spiral arms. Starts at 6. Goes from 1 to 64, whole numbers only.
- **Center**: Where the effect is centerd on the frame. Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1). Each goes from -1 to 2.
- **Read from**: The part of the picture the wedges / tiles show. Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1). Each goes from -1 to 2.
- **Zoom**: Starts at 1. Goes from 0.05 to 20.
- **Rotate**: Starts at 0 degrees. Goes from -360 to 360.
- **Spin**: Turns per loop (whole) or per second; 0 = still. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Scroll**: Mirror tiles: whole mirror periods (two pictures) per loop. 0 = still. Two numbers, starting at 0 and 0. Each goes from -16 to 16.
- **Shrink per repeat**: Log-polar: each ring inwards is this much smaller. Starts at 0.35. Goes from 0.02 to 0.95.
- **Spiral twist**: Log-polar: turns per repeat (use a whole number for no seam). Starts at 0. Goes from -4 to 4.
- **Fall**: Log-polar: repeats traveled per loop (whole) or per second. Positive falls inwards. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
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
- [Hyperbolic Tiling](hyperbolic.md)

## See it working

These templates use it. Open one and press play.

- **Kaleidoscope** (template): Six-fold mirror of a slowly turning color field. Loops exactly.
