# Shape

_Generate_

A flat shape: rectangle, circle, polygon, star, line or ring.

## How to use

1. Pick the shape and set its size, position and color.
2. To cut a hole or join it with another shape, press Cut with another shape: it adds a second shape and a Combine Shapes node, already wired.
3. Move the second shape to change the cut. In Combine Shapes you can also choose Union or Intersect.

## In more detail

A crisp vector shape (rectangle, ellipse, polygon, star, line or ring) with fill, outline and soft edge. Wire number nodes into any setting to animate it.

## Settings

- **Shape**: Choices: Rectangle; Ellipse / circle; Polygon; Star; Line; Ring. Starts as Rectangle.
- **Position X**: Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Position Y**: Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Width**: As a fraction of the frame’s shorter side. Starts at 0.5 of the picture size (0 to 1). Goes from 0 to 3.
- **Height**: As a fraction of the frame’s shorter side. Not used by lines. Starts at 0.5 of the picture size (0 to 1). Goes from 0 to 3.
- **Rotation**: Starts at 0 degrees. Goes from -360 to 360.
- **Corner radius**: Starts at 24 pixels. Goes from 0 to 1000.
- **Sides / points**: Starts at 5. Goes from 3 to 24, whole numbers only.
- **Point sharpness**: Starts at 0.55. Goes from 0 to 1.
- **Thickness**: Ring thickness or line thickness. Starts at 24 pixels. Goes from 0 to 1000.
- **Fill color**: A color, starting at #ff8c40.
- **Outline color**: A color, starting at #ffffff.
- **Outline width**: Centerd on the shape edge. 0 = no outline. Starts at 0 pixels. Goes from 0 to 500.
- **Soft edge**: 0 = a crisp 1px antialiased edge. Starts at 0 pixels. Goes from 0 to 500.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Combine Shapes](combine-shapes.md)

## See it working

These templates use it. Open one and press play.

- **Touch the wall** (template): Touch a phone, tablet or monitor of a Screen Wall and a ring follows your finger across all the screens. Scan the code on each screen, then touch any of them. Wire Screen Touch's Position into anything that should follow a finger.
- **Every thing its own look** (template): Colorful shapes drift across a dark picture and every one gets its own effect and a name tag, even as it moves. Swap the shapes for a camera or video to do it to real things.
- **Turn one picture into another** (template): The pixels of a rainbow picture fly across and rearrange themselves into a gold star on a dark sky. Swap either picture for your own.
