# Draw

_Generate_

Draws your lines and shapes on a see-through background, sharp at any size. A new node shows a sample drawing.

## How to use

1. Wire your picture into Size from, so the drawing has the same size.
2. Press Draw on the picture and draw with a finger, pen or mouse: Pen, Eraser, Line, Rectangle, Ellipse; Move drags, sizes and turns it all, or just a stroke you tap. Your first stroke replaces the sample.
3. Wire Image over your picture with Merge. Animate Drawn from 0 to 1 and the drawing draws itself.
4. A logo as a file? Press Import SVG in the Inspector, then place it with Move. Save SVG saves your drawing as a file.

## In more detail

Freehand drawing and simple shapes, kept as vectors so they stay sharp at any size. Gives a picture on a see-through background, and the first line as a Path.

## Settings

- **Drawing**: The strokes and shapes. Empty (null) shows the sample drawing.
- **Drawn**: How much of the drawing is there, in the order it was made. Animate it from 0 to 1 and it draws itself. Starts at 1. Goes from 0 to 1.
- **Position X**: Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Position Y**: Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Size**: 1 = as drawn. Line widths grow with it. Starts at 1. Goes from 0 to 10.
- **Rotation**: Starts at 0 degrees. Goes from -360 to 360.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Path](../wires/path.md): A curve or route through space (drawn on the picture or a 3D path) that things can follow.

## Connect next

- [Draw Path](draw-path.md)
- [Shape](shape.md)
- [Merge](merge.md)

## See it working

These templates use it. Open one and press play.

- **Poster in layers** (template): A sunset poster in one layer stack: sky gradient, sun shape, drawn hills and birds, a title and grain on top. Open layers on Poster to hide, move or swap them.
- **Sticker sheet** (template): Six drawn stickers with a white rim and a soft shadow on a plain page. Select Six stickers and draw another: it gets the same rim and shadow.
- **Hand-drawn title** (template): A handwritten word that draws itself over a soft background, then holds. Draw your own on The word; Writing speed sets the timing.
