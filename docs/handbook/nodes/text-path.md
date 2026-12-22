# Text on Path

_Curves & Paths_

Writes your text along a curve: each letter turns to follow the line. It draws on a transparent picture, ready to put over your footage.

## How to use

1. Wire a Path into Path (from Draw Path: draw a curve on the picture first). The text appears along it. Wire the Image output over your picture, for instance into a Merge, to see it there.
2. Type your words in Text, pick a Font and a Size, and choose a Color. Spacing opens or closes the gaps between letters.
3. Pick Above, Centered or Below the line. The letters read in the direction the path was drawn: draw it the other way round to flip the text.
4. Slide moves the text along the path. Laps per loop makes it scroll round by itself (on a closed loop it keeps going round).

## Needs to be wired

- **Path** _(needed)_: Wire a path into Path (from Draw Path).

## In more detail

Writes text along a curve you drew with Draw Path. The letters follow the bends and stay upright against the line. Slide the text along the path, or let it scroll round a loop. Needs the app to draw fonts.

## Settings

- **Text**: Text, starting as "Text along a curve".
- **Font**: Pick a font, or type the name of any font installed on this computer. Text, starting as "sans-serif".
- **Size**: Starts at 90 pixels. Goes from 4 to 800.
- **Color**: A color, starting at #ffffff.
- **Letter spacing**: Extra gap between letters. Negative squeezes them together. Starts at 0 pixels. Goes from -20 to 200.
- **Sits**: Which side of the line the letters stand on. Choices: Above the line; Centered on the line; Below the line. Starts as Above the line.
- **Slide**: Moves the text along the path. On a loop, 1 = once round. On a line, 0 = starts at the beginning, 1 = ends at the end. Wire a number to animate it. Starts at 0. Goes from 0 to 1.
- **Laps**: The text travels along the path by itself, this many times per loop (whole numbers: the loop closes exactly) or per second. 0 = it stays put. A line goes there and back. Starts at 0 cycles per loop, or per second (the unit button). Goes from 0 to 16, whole numbers only.
- **Weight** _(advanced)_: 400 = regular, 700 = bold. Starts at 700. Goes from 100 to 900, whole numbers only.
- **Italic** _(advanced)_: A switch, off to start with.

## Wires in

- [Path](../wires/path.md) _(needed)_: A curve or route through space (drawn on the picture or a 3D path) that things can follow.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Draw Path](draw-path.md)
- [Text](text.md)
- [Merge](merge.md)
