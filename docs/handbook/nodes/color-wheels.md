# Color Wheels

_Color_

Tints and brightens the dark parts, the middle and the bright parts of a picture with color wheels, like the grading tools of a video editor.

## How to use

1. Wire a picture into Image, and the Image output into the next effect or into Output.
2. Drag the dot in Lift toward a color to tint the shadows (the dark parts). Gamma is the midtones, Gain the highlights, Offset the whole picture. Farther from the middle = stronger.
3. Drag the Brightness bar under a wheel to make that part darker or brighter.
4. Double-tap a wheel (or a bar) to reset it, or press Reset all wheels.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Tint and brighten the dark parts, the middle and the bright parts of a picture with four color wheels (Lift, Gamma, Gain and Offset in grading apps), then adjust contrast and saturation. A second mode takes ASC CDL values (slope, offset, power, saturation) typed in from other software.

## Settings

- **Mode**: LGG per channel x in the working space: x1 = x^(1/gamma); x2 = x1 * gain; x3 = x2 * (1 - lift) + lift; x4 = x3 + offset; out = (x4 - pivot) * contrast + pivot. Black goes to lift (+offset), white to gain (+offset), gamma bends the mid-tones without moving either. ASC CDL: out = max(x * slope + offset, 0)^power, then saturation about Rec.709 luma (as the CDL spec). Choices: Color wheels; ASC CDL. Starts as Color wheels.
- **Working space**: The space the formula runs in. Display is what colorists expect from display-referred footage (and what CDL values from video-gamma pipelines assume). Linear makes gain behave like exposure. Log makes offset a uniform brightness shift in stops. Choices: Display; Linear light; Cineon log. Starts as Display.
- **Lift color**: Pick a color: only its difference from gray matters (neutral gray = no tint). A color, starting at #808080.
- **Lift master**: Starts at 0. Goes from -0.5 to 0.5.
- **Gamma color**: A color, starting at #808080.
- **Gamma master**: Gamma value = 1 + master. Positive brightens the mid-tones. Starts at 0. Goes from -0.9 to 3.
- **Gain color**: A color, starting at #808080.
- **Gain master**: Gain = 1 + master (a multiplier of white). Starts at 0. Goes from -1 to 3.
- **Offset color** _(advanced)_: A color, starting at #808080.
- **Offset master** _(advanced)_: Starts at 0. Goes from -0.5 to 0.5.
- **Contrast**: Linear slope about the pivot, in the working space. Starts at 1. Goes from 0 to 3.
- **Pivot** _(advanced)_: The display value that contrast leaves unchanged (converted into the working space). 0.435 is the DaVinci Resolve default. Starts at 0.435. Goes from 0.01 to 0.99.
- **Slope R** _(advanced)_: Starts at 1. Goes from 0 to 4.
- **Slope G** _(advanced)_: Starts at 1. Goes from 0 to 4.
- **Slope B** _(advanced)_: Starts at 1. Goes from 0 to 4.
- **Offset R** _(advanced)_: Starts at 0. Goes from -1 to 1.
- **Offset G** _(advanced)_: Starts at 0. Goes from -1 to 1.
- **Offset B** _(advanced)_: Starts at 0. Goes from -1 to 1.
- **Power R** _(advanced)_: Starts at 1. Goes from 0.05 to 4.
- **Power G** _(advanced)_: Starts at 1. Goes from 0.05 to 4.
- **Power B** _(advanced)_: Starts at 1. Goes from 0.05 to 4.
- **Saturation**: Scales color about Rec.709 luma of the working-space values (the ASC CDL definition). Use the Saturation node for luminance-exact results. Starts at 1. Goes from 0 to 4.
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

- [Curves](curves.md)
- [Color Correct](color-adjust.md)
- [Color Space](color-space.md)

## See it working

These templates use it. Open one and press play.

- **Grade a clip** (template): White balance, exposure, color wheels and curves in one frame called Grade. Nothing changes until you move a slider.
- **Teal and orange grade** (template): The classic split-tone look on a colorful test field. Move the same nodes in front of your clip.
