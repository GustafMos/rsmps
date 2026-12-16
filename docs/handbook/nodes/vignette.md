# Vignette

_Stylize_

Darkens (or tints) the corners and edges to draw the eye toward the center.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Amount, Radius and Softness in the panel until it looks right. Radius: 0 = center, 1 = corner of the frame. The vignette starts here.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Amount**: Starts at 0.6. Goes from 0 to 1.
- **Radius**: 0 = center, 1 = corner of the frame. The vignette starts here. Starts at 0.55 of the picture size (0 to 1). Goes from 0 to 1.5.
- **Softness**: Starts at 0.6. Goes from 0.01 to 1.5.
- **Roundness**: 0 = follows the frame shape, 1 = perfect circle. Starts at 0. Goes from 0 to 1.
- **Color**: A color, starting at #000000.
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

- [Chromatic Aberration](chromatic-aberration.md)

## See it working

These templates use it. Open one and press play.

- **VHS look** (template): A test card through tape wobble, color bleed, scanlines and grain. Put your clip in front of the analog node to use it.
- **Teal and orange grade** (template): The classic split-tone look on a colorful test field. Move the same nodes in front of your clip.
