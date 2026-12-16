# Color Space

_Color_

Converts the picture's values between color spaces: sRGB, linear light, gamma 2.2 / 2.4, Display P3, Rec.2020 and the log curves Cineon, S-Log3, LogC3, V-Log, ACEScct, DaVinci.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Input space, Output space and Mix in the panel until it looks right.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Converts the picture's values between color spaces: sRGB, linear light, gamma 2.2 / 2.4, Display P3, Rec.2020 and the log curves Cineon, S-Log3, LogC3, V-Log, ACEScct, DaVinci Intermediate and Samsung Log. Use it to feed a log LUT or to grade in linear.

## Settings

- **Input space**: What the incoming values ARE. The engine's pictures are sRGB, so leave this on sRGB unless an earlier node changed the encoding. Choices: sRGB; Linear sRGB; Gamma 2.2; Rec.709 gamma 2.4; Display P3; Linear P3; P3 D65 gamma 2.4; Linear Rec.2020; Rec.2020 gamma 2.4; Cineon log; Sony S-Log3; ARRI LogC3; Panasonic V-Log; ACEScct; DaVinci Intermediate; Samsung Log Rec.2020. Starts as sRGB.
- **Output space**: What the values become. The result is still shown as sRGB, so a linear or log result looks dark / flat: that is the data, not a bug. Primaries are converted between Rec.709, P3 (D65) and Rec.2020 exactly (matrices derived from the chromaticities, D65 white, no adaptation). Log curves are the TRANSFER curves only (Rec.709 primaries): camera gamuts such as S-Gamut3 or AWG are not applied. Samsung Log is the exception: its gamut is Rec.2020, so From: Samsung Log, To: sRGB is the complete conversion of Galaxy log footage. Camera logs offered here are only those whose published constants are included; F-Log, Canon Log and N-Log are left out. Choices: sRGB; Linear sRGB; Gamma 2.2; Rec.709 gamma 2.4; Display P3; Linear P3; P3 D65 gamma 2.4; Linear Rec.2020; Rec.2020 gamma 2.4; Cineon log; Sony S-Log3; ARRI LogC3; Panasonic V-Log; ACEScct; DaVinci Intermediate; Samsung Log Rec.2020. Starts as Linear sRGB.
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

- [Color Correct](color-adjust.md)
- [Color Wheels](color-wheels.md)
- [Exposure](exposure.md)
