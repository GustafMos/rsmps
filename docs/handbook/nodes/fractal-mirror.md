# Fractal Mirror

_Transform_

Folds, turns and enlarges the picture again and again, so it becomes a kaleidoscope inside a kaleidoscope: shapes that repeat at every size, made of your own picture.

## How to use

1. Wire a picture into Image.
2. Change Rounds, Enlarge and Turn in the panel until it looks right. Rounds: How many times the fold is repeated. Each round doubles the mirrors.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Rounds**: How many times the fold is repeated. Each round doubles the mirrors. Starts at 4. Goes from 1 to 10, whole numbers only.
- **Enlarge**: How much each round enlarges. Higher = finer detail sooner. Starts at 1.5. Goes from 1 to 3.
- **Turn**: How much each round turns. This changes the whole pattern. Starts at 30 degrees. Goes from -180 to 180.
- **Shift**: How far each round moves the picture before the next fold. Two numbers, starting at 0.5 and 0.3. Each goes from -2 to 2.
- **Petals**: Above 0 the whole pattern is first made into a rosette with this many mirrored wedges. Starts at 0. Goes from 0 to 24, whole numbers only.
- **Spin**: Whole turns of every fold per loop: the inner layers turn faster than the outer ones. 0 = still. Starts at 1. Goes from -8 to 8, whole numbers only.
- **Breathe**: The shift swings by this much, once per loop. Starts at 0.1. Goes from 0 to 1.
- **Zoom**: Starts at 1. Goes from 0.1 to 8.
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

- [Kaleidoscope / Mirror](kaleidoscope.md)
- [Kaleidoscope Regions](kaleido-regions.md)
- [Hyperbolic Tiling](hyperbolic.md)
