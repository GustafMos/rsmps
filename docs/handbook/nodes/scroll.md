# Scroll

_Transform_

Slide the image sideways or up and down and wrap it around: the classic seamless scrolling background. Loops by construction.

## How to use

1. Wire a picture into Image.
2. Change Scroll X, Scroll Y and Static offset in the panel until it looks right. Scroll X: Whole image widths traveled each loop. Positive moves right, negative left, 0 = still.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Scroll X**: Whole image widths traveled each loop. Positive moves right, negative left, 0 = still. Starts at 1 cycles per loop. Goes from -32 to 32, whole numbers only.
- **Scroll Y**: Whole image heights traveled each loop. Positive moves down, negative up. Starts at 0 cycles per loop. Goes from -32 to 32, whole numbers only.
- **Static offset**: Starting position as a fraction of the image size. Two numbers, starting at 0 and 0 of the picture size (0 to 1). Each goes from -1 to 1.
- **Filter**: Choices: Smooth; Sharp. Starts as Smooth.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Array](array.md)
- [Transform](transform.md)

## See it working

These templates use it. Open one and press play.

- **Retro green plasma** (template): Scrolling noise in the four greens of a handheld, with scanlines. Loops exactly.
