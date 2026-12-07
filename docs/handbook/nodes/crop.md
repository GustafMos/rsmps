# Crop

_Transform_

Cut the image down to a rectangle. The output is smaller; pixels are not resampled.

## How to use

1. Wire a picture into Image.
2. Change Crop by, Top-left and Size in the panel until it looks right.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Crop by**: Choices: Rectangle; Trim edges. Starts as Rectangle.
- **Top-left**: Two numbers, starting at 0 and 0 of the picture size (0 to 1). Each goes from 0 to 1.
- **Size**: Two numbers, starting at 1 and 1 of the picture size (0 to 1). Each goes from 0 to 1.
- **Trim left**: Starts at 0 pixels. Goes from 0 to 8000.
- **Trim right**: Starts at 0 pixels. Goes from 0 to 8000.
- **Trim top**: Starts at 0 pixels. Goes from 0 to 8000.
- **Trim bottom**: Starts at 0 pixels. Goes from 0 to 8000.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Pad Canvas](pad.md)
