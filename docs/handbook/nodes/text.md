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
- **Font files** _(advanced)_: Your own .woff2 or .ttf, used instead of Font. It goes along with the project and onto a live page. Up to 4. Your own files: drop them on the node or choose them here.
- **One word per line**: Each line of Text is shown on its own, chosen by Word number. A switch, off to start with.
- **Word number**: 0 is the first line. In between, one fades into the next. Starts at 0. At least -100000.
- **Alignment**: Choices: Left; Center; Right. Starts as Center.
- **Letter spacing**: Extra gap between letters, as a share of the size. 0.1 = a bit wider, negative = tighter. Starts at 0. Goes from -0.5 to 3.
- **Color**: A color, starting at #ffffff.
- **Position X**: Anchor point; left/center/right alignment decides which side of the text sits here. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Position Y**: Vertical center of the text block. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Line height**: Starts at 1.2. Goes from 0.5 to 3.
- **Fit width** _(advanced)_: Shrinks the words until they are no wider than this share of the picture: one line, on a tall screen as many as Tall: lines. 0 = off. Letter effects are left out. Starts at 0. Goes from 0 to 1.
- **Position marks** _(advanced)_: Choices: Middle of the text; Top of the text. Starts as Middle of the text.
- **Tall: size** _(advanced)_: The size on a tall screen (a phone). 0 = as Size. Starts at 0 pixels. Goes from 0 to 2000.
- **Tall: position Y** _(advanced)_: -1 = as Position Y. Starts at -1. Goes from -1 to 1.5.
- **Tall: lines** _(advanced)_: Starts at 2. Goes from 1 to 6, whole numbers only.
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
