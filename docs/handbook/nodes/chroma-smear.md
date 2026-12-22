# Chroma Smear

_Stylize_

Color smear for a video-mixer look (not temporal feedback; for that see Feedback).

## How to use

1. Wire a picture into Image. You can also wire a mask into Mask (optional).
2. Band colors can be pictures: set Palette mix above 0, then drag a wire onto the dot at the left of a color's row in Band colors. Up to 32 colors can be pictures.
3. Change Smear amount, Red length and Green length in the panel until it looks right. Red length: Mean length of the exponential smear.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Color smear for a video-mixer look (not temporal feedback; for that see Feedback). Smears each color channel a different distance in a different direction, boosts saturation, recolors brightness bands through a palette and lets contours ripple outward: the look of a video mixer fed back into itself.

## Settings

- **Smear amount**: Starts at 1. Goes from 0 to 1.
- **Red length**: Mean length of the exponential smear. Starts at 90 pixels. Goes from 0 to 800.
- **Green length**: Starts at 40 pixels. Goes from 0 to 800.
- **Blue length**: Starts at 130 pixels. Goes from 0 to 800.
- **Red direction** _(advanced)_: Starts at 0 degrees. Goes from -180 to 180.
- **Green direction** _(advanced)_: Starts at 0 degrees. Goes from -180 to 180.
- **Blue direction** _(advanced)_: Starts at 180 degrees. Goes from -180 to 180.
- **Saturation boost**: Starts at 1.6. Goes from 0 to 4.
- **Band colors**: Dark to light. Brightness bands of the picture take these colors. Wire a picture into the dot on a color's row to use it instead (up to 32). A list of colors (5 to start with).
- **Blend through** _(advanced)_: How one stop turns into the next. Mix = a plain crossfade. Hue = the color travels around the color wheel. Lightness / Saturation = that one smoothly, the rest switches over in the middle. Grainy dissolve = scattered dots switch over, the same dots every frame. Choices: Mix; Hue, around the wheel; Lightness; Saturation; Grainy dissolve. Starts as Mix.
- **Picture fit** _(advanced)_: What a picture stop does when its shape differs from the frame. Stretch = bent to match. Fill = keeps its shape, covers the frame, the overflow is cut off. Fit inside = keeps its shape and shows all of it; the strips it does not reach are see-through (not the stop color). Choices: Stretch; Fill, crop the rest; Fit inside, clear edges. Starts as Stretch.
- **Palette mix**: 0 = keep the picture colors, 1 = fully banded through the palette. Starts at 0. Goes from 0 to 1.
- **Brightness bands** _(advanced)_: Starts at 6. Goes from 2 to 24, whole numbers only.
- **Color cycling** _(advanced)_: Cycles of the palette: per loop (whole) or per second. 0 = still. Starts at 0 cycles per loop, or per second (the unit button). Goes from 0 to 8, whole numbers only.
- **Palette offset** _(advanced)_: Starts at 0. Goes from 0 to 1.
- **Contour ripple**: Each pass pushes the picture along its own brightness gradient. Starts at 0 pixels. Goes from 0 to 60.
- **Ripple passes** _(advanced)_: Starts at 3. Goes from 1 to 8, whole numbers only.
- **Interference lines**: Starts at 0. Goes from 0 to 1.
- **Seed** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.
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
- [Color rows](../wires/image.md) _(optional)_: A picture or a color wired into the dot on a color row replaces that color (up to 32 rows).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Analog Video](analog-video.md)
- [Dust & Scratches](specks.md)
- [Chromatic Aberration](chromatic-aberration.md)
