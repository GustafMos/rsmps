# Screen Frame

_Stylize_

Adds a sci-fi display frame with two small text labels on top of your picture.

## How to use

1. Wire a picture after the node you want it on, or wire nothing to get just the frame.
2. Type your own words in Top right text and Bottom left text.
3. Change Line color, Margin and Line thickness to fit your picture.
4. Turn Glow up for a neon look.

## In more detail

Draws a thin technical frame over the picture: corner brackets, a dotted border with tick marks, small crosshairs and two short labels in blocky letters. Works on its own too, on a see-through background.

## Settings

- **Top right text**: Capital letters, digits and the usual symbols. Empty = no text. Text, starting as "SIGNAL // 01".
- **Bottom left text**: Text, starting as "LIVE FEED".
- **Line color**: A color, starting at #73f2ff.
- **Margin**: Space between the picture edge and the frame. Starts at 28 pixels. Goes from 0 to 300.
- **Line thickness**: Starts at 2 pixels. Goes from 1 to 12.
- **Corner length**: As a fraction of the shorter side. Starts at 0.12. Goes from 0 to 0.5.
- **Border line**: Choices: Dotted; Solid; None. Starts as Dotted.
- **Tick marks**: A switch, on to start with.
- **Double corners**: A switch, off to start with.
- **Crosshairs**: Choices: None; One in the middle; Four at the thirds. Starts as One in the middle.
- **Text size**: Height of the letters. Starts at 24 pixels. Goes from 7 to 120.
- **Glow**: Starts at 0.6. Goes from 0 to 3.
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

- [Image](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Dot Screen](dot-screen.md)
- [Bloom](bloom.md)
- [Text](text.md)

## See it working

These templates use it. Open one and press play.

- **Dot Screen** (template): Your clip as a glowing grid of dots on a dark display, inside a thin sci-fi frame with two small labels. Change the words and colors.
- **Glow Blobs** (template): Your clip melted into soft bright cyan shapes on near-black, with a strong blue glow, fine scan lines and a thin frame. Change Blob size to taste.
