# Dust & Scratches

_Stylize_

Tape dropouts, dust, dots, blocks and film scratches drawn as editable particles over the picture: density, clustering, length, thickness, shape, color, opacity, blend, flicker and drift.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Animate, Amount and Shape in the panel until it looks right. Animate: Off = one frozen pattern. On = the pattern changes every N frames and loops with the project.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Tape dropouts, dust, dots, blocks and film scratches drawn as editable particles over the picture: density, clustering, length, thickness, shape, color, opacity, blend, flicker and drift. The same generator that Analog Video uses for its dropouts.

## Settings

- **Animate**: Off = one frozen pattern. On = the pattern changes every N frames and loops with the project. A switch, off to start with.
- **Amount**: Density. 0 = none. Starts at 0.4. Goes from 0 to 1.
- **Shape**: Streak = horizontal dropout with a decaying tail. Scratch = long vertical hair, like film. Choices: Streak; Dash; Dot; Block; Scratch. Starts as Streak.
- **Burstiness** _(advanced)_: 0 = evenly scattered. 1 = a few clusters and bad frames, empty elsewhere. Starts at 0.55. Goes from 0 to 1.
- **Where** _(advanced)_: Real dropouts concentrate in bands instead of covering the picture evenly. Choices: Uniform; Bottom band; Rolling band. Starts as Uniform.
- **Band position** _(advanced)_: Starts at 0.7 of the picture size (0 to 1). Goes from 0 to 1.
- **Band width** _(advanced)_: Starts at 0.22 of the picture size (0 to 1). Goes from 0.03 to 0.5.
- **Band rolls** _(advanced)_: Needs Animate. 0 = the band stands still. Starts at 1 cycles per loop, or per second (the unit button). Goes from -8 to 8, whole numbers only.
- **Length min** _(advanced)_: Lengths are long-tailed: most specks are near the minimum, a few reach the maximum. Starts at 10 pixels. Goes from 1 to 400.
- **Length max**: Starts at 260 pixels. Goes from 1 to 1500.
- **Thickness**: A scan line is 2 pixels at the project size. Dots grow in every direction. Starts at 1.5. Goes from 0.25 to 6.
- **Tail falloff** _(advanced)_: Streak only. 0 = the tail fades slowly over its whole length, 1 = the head is a bright dot with a short fade. Starts at 0.3. Goes from 0 to 1.
- **Softness** _(advanced)_: 0 = hard pixel edges. Starts at 0.35. Goes from 0 to 1.
- **Color mode**: Choices: Picture, brightened; White; Black; Custom color; Random of two. Starts as Picture, brightened.
- **Color**: A color, starting at #fff2d9.
- **Second color** _(advanced)_: A color, starting at #8cccff.
- **Brightening** _(advanced)_: How far the picture color is pushed to white. Starts at 0.8. Goes from 0 to 1.
- **Dark share** _(advanced)_: Fraction of specks that drop to black instead (From the picture / White only). Starts at 0.1. Goes from 0 to 1.
- **Opacity**: Starts at 0.95. Goes from 0 to 1.
- **Blend**: Choices: Replace; Add; Screen. Starts as Replace.
- **Color loss** _(advanced)_: How much of the picture color under a speck is lost. Starts at 0.7. Goes from 0 to 1.
- **Change every N** _(advanced)_: Needs Animate. 0 = one fixed pattern. Starts at 2. Goes from 0 to 24, whole numbers only.
- **Drift X** _(advanced)_: Picture widths per loop (whole) or per second. Combine with 0 flicker for specks that travel. Starts at 0 cycles per loop, or per second (the unit button). Goes from -8 to 8, whole numbers only.
- **Drift Y** _(advanced)_: Starts at 0 cycles per loop, or per second (the unit button). Goes from -8 to 8, whole numbers only.
- **Specks seed** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.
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

- [Analog Video](analog-video.md)
- [Chroma Smear](chroma-smear.md)
- [Film Gauge](film-gauge.md)
