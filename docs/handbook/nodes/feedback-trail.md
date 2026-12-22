# Feedback Warp

_Filter_

Warped echoes: leaves a trail of fading copies behind the picture, each one moved, scaled, turned, recolored and softened a little more than the last.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Echoes come from, Echoes and Echo spacing in the panel until it looks right. Echoes: In "earlier frames" mode every echo re-renders the input once.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Warped echoes: leaves a trail of fading copies behind the picture, each one moved, scaled, turned, recolored and softened a little more than the last. Works on moving footage (echoes come from earlier frames) or on a still image (echoes are copies of it). For plain unmoved echoes use Echo; for endless recursion use Feedback.

## Settings

- **Echoes come from**: Choices: Earlier frames; Copies of frame. Starts as Earlier frames.
- **Echoes**: In "earlier frames" mode every echo re-renders the input once. Starts at 8. Goes from 1 to 48, whole numbers only.
- **Echo spacing**: In frames. Starts at 2. Goes from 1 to 48, whole numbers only.
- **Fade per echo**: Each echo keeps this fraction of the previous one. Starts at 0.75. Goes from 0 to 1.
- **Blend**: Choices: Lighten; Add; Behind. Starts as Lighten.
- **Shift X per echo**: Starts at 14 pixels. Goes from -400 to 400.
- **Shift Y per echo**: Starts at 0 pixels. Goes from -400 to 400.
- **Scale per echo**: Below 1 spirals into a tunnel, above 1 blooms outward. Starts at 1. Goes from 0.5 to 1.5.
- **Turn per echo**: Starts at 0 degrees. Goes from -45 to 45.
- **Pivot X** _(advanced)_: Starts at 0.5 of the picture size (0 to 1). Goes from 0 to 1.
- **Pivot Y** _(advanced)_: Starts at 0.5 of the picture size (0 to 1). Goes from 0 to 1.
- **Hue shift per echo**: Starts at 0 degrees. Goes from -180 to 180.
- **Darken per echo** _(advanced)_: Older echoes sink into the dark, for depth. Starts at 0.12. Goes from 0 to 0.6.
- **Desaturate** _(advanced)_: Per echo. Starts at 0. Goes from 0 to 0.6.
- **Blur growth** _(advanced)_: Per echo. Starts at 0 pixels. Goes from 0 to 20.
- **Live delay** _(advanced)_: On a live source: By pictures counts drawn pictures, so the delay grows when the computer is slow. By the clock keeps the delay the same in seconds and gets choppier instead. Choices: By pictures; By the clock. Starts as By pictures.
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

- [Directional Blur](directional-blur.md)
- [Pixel Sort](pixel-sort.md)
- [Datamosh](datamosh.md)
