# Text

_Generate_

Draws text on a transparent image, with optional outline. Needs the app to rasterize fonts (empty in headless runs).

## How to use

1. It already works on its own. To feed it, wire a picture into Size from.
2. Change Text, Font and Size in the panel until it looks right. Font: Pick a font, or type the name of any font installed on this computer.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Settings

- **Text**: Text, starting as "Hello".
- **Font**: Pick a font, or type the name of any font installed on this computer. Text, starting as "sans-serif".
- **Size**: Starts at 96 pixels. Goes from 1 to 2000.
- **Weight**: 400 = regular, 700 = bold. Starts at 700. Goes from 100 to 900, whole numbers only.
- **Italic**: A switch, off to start with.
- **Alignment**: Choices: Left; Center; Right. Starts as Center.
- **Letter spacing**: Extra gap between letters, as a share of the size. 0.1 = a bit wider, negative = tighter. Starts at 0. Goes from -0.5 to 3.
- **Color**: A color, starting at #ffffff.
- **Position X**: Anchor point; left/center/right alignment decides which side of the text sits here. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Position Y**: Vertical center of the text block. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Line height**: Starts at 1.2. Goes from 0.5 to 3.
- **Word spacing** _(advanced)_: Extra gap between words, as a share of the size. Starts at 0. Goes from -0.5 to 3.
- **Outline width**: Starts at 0 pixels. Goes from 0 to 200.
- **Outline color**: A color, starting at #000000.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Letter effects](../wires/letters.md) _(optional)_: Effects for the letters of a Text node (typing in, moving letters, letter colors), chained one after another.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Known limitations

The command line cannot draw fonts: the text comes out empty there. Export from the app instead.

## Connect next

- [Subtitles](subtitles.md)

## See it working

These templates use it. Open one and press play.

- **Build your own glitch** (template): A glitch made from small parts: split the colors, tear rows, pixelate patches, and let random bursts switch it on and off. Follow the numbers 1 to 5.
- **Logo fall with Infinite Zoom** (template): A letter that keeps falling into its own hole. Type another letter, or put a logo with a hole in it in place of the text.
- **VHS look** (template): A test card through tape wobble, color bleed, scanlines and grain. Put your clip in front of the analog node to use it.
