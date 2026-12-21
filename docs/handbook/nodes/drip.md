# Drip

_Filter_

Pulls the picture down in uneven streaks, like wet paint or a melting screen.

## How to use

1. Wire a picture (or the result of any effect) into Image.
2. Raise Length for longer drips and Unevenness for a more ragged look. Streak width sets how fat each drip is.
3. The drips grow from nothing to full length over the loop. Speed changes how fast; a negative Speed runs it backwards, so the drips flow back up into the picture. Turn off "Grow over the loop" for a still picture.
4. Optional: wire a mask into "Where it drips more". White parts drip more, black parts do not drip.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Pulls the picture down in uneven streaks, like wet paint running or a screen melting. The streaks grow over the loop by default; switch that off for a still picture. Optionally wire a mask so it drips more where the mask is white.

## Settings

- **Length**: How far the longest drips run. Starts at 120 pixels. Goes from 0 to 2000.
- **Unevenness**: 0 = all drips the same length, 1 = very ragged. Starts at 0.6. Goes from 0 to 1.
- **Streak width**: Starts at 14 pixels. Goes from 1 to 200.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Grow over the loop**: The drips grow from nothing at the start of the loop to full length at the end. Off = still, full length. A switch, on to start with.
- **Speed**: How fast the drips grow over the loop. Negative runs it backwards: the drips flow back up and the loop ends on the clean picture. Starts at 1. Goes from -4 to 4.
- **Drips come from** _(advanced)_: Choices: Light parts; Dark parts. Starts as Light parts.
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
- [Where it drips more](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Wave Warp](wave-warp.md)
- [Liquid Warp](liquid-warp.md)
- [Pixel Sort](pixel-sort.md)

## See it working

These templates use it. Open one and press play.

- **Melting Sun** (template): A glowing sun drips and melts into a warm, fading trail. Loops exactly. Swap the sun for your own picture.
