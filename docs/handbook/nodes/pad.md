# Pad Canvas

_Transform_

Make the canvas bigger by adding margins or by reaching a target aspect ratio, and fill the new area.

## How to use

1. Wire a picture into Image.
2. Change Pad by, Left and Right in the panel until it looks right.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Pad by**: Choices: Add margins; Reach aspect ratio. Starts as Add margins.
- **Left**: Starts at 16 pixels. Goes from 0 to 8000.
- **Right**: Starts at 16 pixels. Goes from 0 to 8000.
- **Top**: Starts at 16 pixels. Goes from 0 to 8000.
- **Bottom**: Starts at 16 pixels. Goes from 0 to 8000.
- **Aspect width**: Starts at 16. Goes from 1 to 100, whole numbers only.
- **Aspect height**: Starts at 9. Goes from 1 to 100, whole numbers only.
- **Image position**: Where the original sits inside the new area. 0.5, 0.5 centers it. Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1). Each goes from 0 to 1.
- **Fill with**: Choices: Transparent; Color; Stretch edge pixels; Mirror; Repeat. Starts as Transparent.
- **Color**: Wire a picture to paint the new area pixel by pixel. A color, starting at #000000.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Crop](crop.md)
