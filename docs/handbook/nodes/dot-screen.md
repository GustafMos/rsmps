# Dot Screen

_Stylize_

Turns the picture into rows of glowing dots, like a lit-up display panel.

## How to use

1. Wire a picture or clip into Image. It looks right straight away: dark blue screen, cyan dots.
2. Change Dot spacing to make the grid coarser or finer.
3. Change the three colors to recolor it (Screen is the dark background).
4. Put Screen Frame after it for the corner brackets and labels.

## Needs to be wired

- **Image** _(needed)_: Wire the picture or clip you want to turn into dots.

## In more detail

Shows the picture as a glowing grid of round dots on a dark screen, like an old display. Bright parts get bigger, brighter dots. Pick two or three colors and how much glow.

## Settings

- **Dot spacing**: Distance between dots: one dot per square cell of this size, counted from the top left corner. Small = fine grid, large = chunky. Wire Pixelate's Pixel size in, or pick it under Same pixel size as..., to line effects up. Starts at 8 pixels. Goes from 3 to 60.
- **Tones**: Choices: Two tones; Three tones; Smooth. Starts as Three tones.
- **Contrast**: Higher = more dots go dark or fully bright. Starts at 1.4. Goes from 0.3 to 4.
- **Glow**: Starts at 0.7. Goes from 0 to 3.
- **Screen**: A color, starting at #030917.
- **Mid dots**: A color, starting at #1a61f2.
- **Bright dots**: A color, starting at #80faff.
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

- [Screen Frame](screen-frame.md)
- [Halftone](halftone.md)
- [Bloom](bloom.md)

## See it working

These templates use it. Open one and press play.

- **Dot Screen** (template): Your clip as a glowing grid of dots on a dark display, inside a thin sci-fi frame with two small labels. Change the words and colors.
