# Chroma Smear

_Stylize_

Color smear for a video-mixer look (not temporal feedback; for that see Feedback).

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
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
- **Band colors**: Dark to light. Brightness bands of the picture take these colors. A list of colors (5 to start with).
- **Palette mix**: 0 = keep the picture colors, 1 = fully banded through the palette. Starts at 0. Goes from 0 to 1.
- **Brightness bands** _(advanced)_: Starts at 6. Goes from 2 to 24, whole numbers only.
- **Color cycling** _(advanced)_: Whole cycles of the palette per loop. 0 = still. Starts at 0 cycles per loop. Goes from 0 to 8, whole numbers only.
- **Palette offset** _(advanced)_: Starts at 0. Goes from 0 to 1.
- **Contour ripple**: Each pass pushes the picture along its own brightness gradient. Starts at 0 pixels. Goes from 0 to 60.
- **Ripple passes** _(advanced)_: Starts at 3. Goes from 1 to 8, whole numbers only.
- **Interference lines**: Starts at 0. Goes from 0 to 1.
- **Seed** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Analog Video](analog-video.md)
- [Specks / Dropouts](specks.md)
- [Chromatic Aberration](chromatic-aberration.md)
