# White Balance

_Color_

Corrects color cast in linear light with a real chromatic adaptation (Bradford or CAT16).

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Mode, Temperature and Tint in the panel until it looks right. Mode: All maths runs in LINEAR light (sRGB curve removed, Rec.709 primaries, D65 white).
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Corrects color cast in linear light with a real chromatic adaptation (Bradford or CAT16). Set the color temperature (Kelvin) and tint, pick something that should be gray, or let it estimate the cast automatically.

## Settings

- **Mode**: All maths runs in LINEAR light (sRGB curve removed, Rec.709 primaries, D65 white). Choices: Temperature and tint; Pick neutral; Automatic. Starts as Temperature and tint.
- **Temperature**: In kelvin. The color temperature of the LIGHT in the scene, as in a raw converter: set 3200 for tungsten-lit footage and the picture turns cooler to compensate. 6500 leaves the picture alone. In the other modes this is an extra adjustment on top. Starts at 6500. Goes from 2000 to 12000.
- **Tint**: Moves along the line perpendicular to the temperature locus (Duv). Positive = magenta, negative = green. Starts at 0. Goes from -1 to 1.
- **Neutral color**: The color of something that should be gray or white in the picture. It is mapped to neutral (equal R, G, B) and everything else follows. Less opacity makes the correction weaker. Wire a picture to correct each pixel by its own neutral color (a map of the light). A color, starting at #808080.
- **Estimate from**: Both run on a 48 px downsample of the picture. Choices: Gray world; White patch. Starts as Gray world.
- **Estimate at**: The cast is measured once on the input at this time and stays fixed for the whole clip, so it never flickers. Starts at 0 seconds. Goes from 0 to 3600.
- **Strength**: How much of the neutral / automatic correction is applied. Starts at 1. Goes from 0 to 1.
- **Adaptation**: Choices: Bradford; CAT16. Starts as Bradford.
- **Preserve luminance**: Rescales each pixel so its Rec.709 luminance is the same as before the correction. A switch, on to start with.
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
- [Paper Clean](paper-clean.md)
- [Recolor](recolor.md)

## See it working

These templates use it. Open one and press play.

- **Grade a clip** (template): White balance, exposure, color wheels and curves in one frame called Grade. Nothing changes until you move a slider.
