# LUT

_Color_

Applies a .cube lookup table (1D or 3D, up to 65 points) with tetrahedral or trilinear interpolation, an intensity mix, and input / output color spaces for log LUTs.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Choose your file in LUT file. Change Interpolation, Intensity and Input space in the panel until it looks right. Intensity: Blend between the picture and the LUT result.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **LUT file**: A .cube file, 1D or 3D. With several files, each batch item uses its own. With none, the picture passes through. Your own files: drop them on the node or choose them here.
- **Interpolation**: Tetrahedral is what grading apps use: it keeps the gray axis smooth. Trilinear is the classic 8-corner blend. 1D LUTs are always linearly interpolated per channel. Choices: Tetrahedral; Trilinear. Starts as Tetrahedral.
- **Intensity**: Blend between the picture and the LUT result. Starts at 1. Goes from 0 to 1.
- **Input space**: The encoding the LUT expects at its input. The picture (sRGB) is converted to it first: use e.g. S-Log3 for a log-to-Rec.709 LUT after a Color Space conversion, or leave sRGB for a creative look that expects display values. Log entries are curve-only (Rec.709 primaries). Choices: sRGB; Linear sRGB; Gamma 2.2; Rec.709 gamma 2.4; Display P3; Linear P3; P3 D65 gamma 2.4; Linear Rec.2020; Rec.2020 gamma 2.4; Cineon log; Sony S-Log3; ARRI LogC3; Panasonic V-Log; ACEScct; DaVinci Intermediate; Samsung Log Rec.2020. Starts as sRGB.
- **Output space**: The encoding the LUT writes. The result is converted back to sRGB for the picture. Choices: sRGB; Linear sRGB; Gamma 2.2; Rec.709 gamma 2.4; Display P3; Linear P3; P3 D65 gamma 2.4; Linear Rec.2020; Rec.2020 gamma 2.4; Cineon log; Sony S-Log3; ARRI LogC3; Panasonic V-Log; ACEScct; DaVinci Intermediate; Samsung Log Rec.2020. Starts as sRGB.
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
- [Color Space](color-space.md)
- [Color Wheels](color-wheels.md)
