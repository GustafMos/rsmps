# Saturation / Vibrance

_Color_

Changes color intensity without changing brightness. The default scales chroma in OKLab (hue and perceived lightness stay put, out-of-gamut colors lose chroma instead of clipping).

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Method, Saturation and Vibrance in the panel until it looks right. Saturation: 1 = unchanged, 0 = gray (luminance is kept in the first two methods).
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Changes color intensity without changing brightness. The default scales chroma in OKLab (hue and perceived lightness stay put, out-of-gamut colors lose chroma instead of clipping). Also linear-light luma-weighted and classic HSL modes, vibrance, and roll-off in shadows and highlights.

## Settings

- **Method**: OKLab: chroma is scaled at constant OKLab lightness and hue. Linear: color is moved toward / away from its Rec.709 luma Y in LINEAR light (Y is constant). Both reduce chroma at the gamut edge instead of clipping. HSL scales saturation of the encoded values; it is the cheap legacy method and shifts brightness. Choices: OKLab chroma; Linear light; HSL. Starts as OKLab chroma.
- **Saturation**: 1 = unchanged, 0 = gray (luminance is kept in the first two methods). Starts at 1. Goes from 0 to 4.
- **Vibrance**: Positive boosts muted colors more than already vivid ones. Negative tames the vivid ones first. Measured in OKLab chroma. Starts at 0. Goes from -1 to 1.
- **Protect skin tones**: Reduces positive vibrance on orange-red skin hues (a heuristic band around one OKLCh hue angle). Starts at 0.5. Goes from 0 to 1.
- **Shadow rolloff**: Fades the saturation change out in the shadows (below about 40% OKLab lightness). Starts at 0. Goes from 0 to 1.
- **Highlight rolloff**: Fades the saturation change out in the highlights (above about 60% OKLab lightness). Starts at 0. Goes from 0 to 1.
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
- [Color Wheels](color-wheels.md)
