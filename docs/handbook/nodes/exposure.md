# Exposure

_Color_

Exposure in stops in linear light, with black point, a soft highlight shoulder, and an optional filmic tone map (extended Reinhard or Hable / Uncharted 2).

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Exposure, Black point and Highlight rolloff in the panel until it looks right. Exposure: Multiplies LINEAR light by 2^stops (one stop = double / half the light).
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Exposure**: Multiplies LINEAR light by 2^stops (one stop = double / half the light). Starts at 0. Goes from -8 to 8.
- **Black point**: Linear value that becomes black: v = (lin - black) / (1 - black), applied before the exposure. Starts at 0. Goes from 0 to 0.5.
- **Highlight rolloff**: Soft shoulder: values above the knee (1 - roll-off, linear) approach white smoothly instead of clipping. 0 = hard clip. Starts at 0. Goes from 0 to 1.
- **Tone map**: Per-channel curves applied to the exposed LINEAR values. Extended Reinhard: x(1 + x/W^2)/(1 + x). Hable: the Uncharted 2 curve normalized so the white point maps to 1. These are simple documented curves, NOT ACES or AgX. They darken the mid-tones: add exposure to compensate. Choices: Shoulder only; Extended Reinhard; Filmic Hable. Starts as Shoulder only.
- **White point**: The linear value that maps to white. Starts at 4. Goes from 1 to 16.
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

- [Color Adjust](color-adjust.md)
- [Color Space](color-space.md)
- [Scope](scope.md)

## See it working

These templates use it. Open one and press play.

- **Grade a clip** (template): White balance, exposure, color wheels and curves in one frame called Grade. Nothing changes until you move a slider.
