# ASCII Art

_Stylize_

Redraws the picture as text. With Motion on, the text moves: falling digital rain, a scrolling ticker, typing, a decoding screen or a ripple of light.

## How to use

1. Wire a picture or clip into Image.
2. Open Motion and choose Rain. The characters start to fall right away.
3. Set Color to Terminal for the classic green, and turn Glow up a little.
4. Use Picture shows to decide how much of your picture is visible in the rain (0 = pure rain), and Speed for how fast.

## Needs to be wired

- **Image** _(needed)_: The picture or clip to turn into text.

## In more detail

Redraws the picture as a grid of text characters. Pick a character set (classic ramp, blocks, braille dots, digits, your own text), match by brightness or by the shape of each cell so edges become / \ | and _, and color it like the source, one ink, a palette or a green terminal. Also outputs the glyphs as a mask.

## Settings

- **Characters**: Choices: Classic ramp; Long ramp; Blocks  ░▒▓█; Braille dots; Line pieces; Binary 0 1; Digits; Letters only; All printable; My own characters. Starts as Classic ramp.
- **My characters** _(advanced)_: Any text. The characters are sorted by how much ink they use, so it works as a light-to-dark ramp whatever you type. Text, starting as " .oO@".
- **Font** _(advanced)_: Empty = the built-in bitmap font (works everywhere, identical every time). Choose a system font to use its glyphs when the app can draw text. Text.
- **Character width**: Width of one character cell. The height follows the font shape. Starts at 8 pixels. Goes from 3 to 120.
- **On the pixel grid** _(advanced)_: On: the size is set by a Pixel size and a whole number of pixels per letter, so every letter covers whole art pixels, edge to edge with Pixelate at the same size. Off: Character width, as before. A switch, off to start with.
- **Pixel size** _(advanced)_: Size of one art pixel. Wire Pixelate's Pixel size in, or pick it under Same pixel size as..., to line effects up. Starts at 4 pixels. Goes from 1 to 64.
- **Pixels per letter** _(advanced)_: How many art pixels wide one letter is. The height follows the font shape, in whole pixels. Starts at 2. Goes from 1 to 16, whole numbers only.
- **Output size** _(advanced)_: Choices: Same as the picture; Exact grid. Starts as Same as the picture.
- **Font pixel size** _(advanced)_: Starts at 2. Goes from 1 to 16, whole numbers only.
- **Match by** _(advanced)_: Choices: Brightness; Shape. Starts as Brightness.
- **Favor edges** _(advanced)_: Higher = in busy cells the line shape matters more than the average brightness. Starts at 0.6. Goes from 0 to 1.
- **Contrast** _(advanced)_: Starts at 1.2. Goes from 0.2 to 4.
- **Gamma** _(advanced)_: Above 1 uses fewer dense characters. Starts at 1. Goes from 0.2 to 3.
- **Brightness** _(advanced)_: Starts at 0. Goes from -1 to 1.
- **Invert** _(advanced)_: Dark picture parts get dense characters. A switch, off to start with.
- **Color**: Choices: From the picture; One ink color; Nearest palette color; Terminal. Starts as From the picture.
- **Terminal color** _(advanced)_: Choices: Green phosphor; Amber; White. Starts as Green phosphor.
- **Ink color** _(advanced)_: A color, starting at #f2f2f2.
- **Palette** _(advanced)_: A list of colors (5 to start with).
- **Color boost** _(advanced)_: Starts at 1.5. Goes from 0.5 to 3.
- **Background** _(advanced)_: Choices: Black; A color; Blurred picture; Transparent. Starts as Black.
- **Background color** _(advanced)_: A color, starting at #05080d.
- **Glow**: Soft light around the characters, like a monitor. Starts at 0. Goes from 0 to 3.
- **Motion**: Choices: Still (The picture as text, not moving); Rain (Streams of characters fall down the picture like green digital rain. Your picture shows through the rain); Scroll (The whole grid of characters slides and wraps around, like a news ticker); Type on (The characters appear one by one in reading order, with a block cursor, then stay); Shuffle (Every cell flips through random characters, then settles on the right one, like a decoding screen); Wave (Brightness ripples across the characters). Starts as Still.
- **Speed**: How many times it happens in one loop (falls, screens, typings, decodings or waves). With Loop on it is rounded to a whole number so the loop is seamless. Starts at 2 cycles per loop, or per second (the unit button). Goes from 0 to 32.
- **Direction** _(advanced)_: Choices: Up; Down; Left; Right. Starts as Up.
- **Smooth** _(advanced)_: Off = the grid jumps one whole character at a time, like a terminal. On = it glides. A switch, off to start with.
- **Trail length** _(advanced)_: How many characters of fading tail follow each bright head. Starts at 14. Goes from 2 to 80, whole numbers only.
- **Density** _(advanced)_: How crowded each column is. Low = a few lonely streams. Starts at 0.6. Goes from 0 to 1.
- **Picture shows**: 0 = pure rain. Higher = the rain is brighter where your picture is bright, and a faint picture shows between the streams. Starts at 0.6. Goes from 0 to 1.
- **Change rate** _(advanced)_: How often each character swaps for another, per second. Starts at 3 Hz. Goes from 0 to 30.
- **Settle** _(advanced)_: 0 = the characters never settle. 1 = every cell ends on the right character. Starts at 0.8. Goes from 0 to 1.
- **Head color** _(advanced)_: The color of the bright head of each stream (and the typing cursor). A color, starting at #d9ffe0.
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
- [Glyph mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Scanlines](scanlines.md)
- [Pixelate](pixelate.md)

## See it working

These templates use it. Open one and press play.

- **Matrix Rain** (template): Your picture or clip as green falling text, with bright heads and fading tails. Swap the gradient for your own.
