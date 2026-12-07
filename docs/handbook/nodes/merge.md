# Merge

_Composite_

Put a foreground over a background with a blend mode. The background sets the output size.

## How to use

1. Wire a picture into Background.
2. You can also wire a picture into Foreground and a mask into Mask (optional).
3. Change Blend, Opacity and Position in the panel until it looks right.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Background** _(needed)_: Wire a picture here.

## Settings

- **Blend**: Choices: Normal; Add; Multiply; Screen; Overlay; Darken; Lighten; Difference. Starts as Normal.
- **Opacity**: Starts at 1. Goes from 0 to 1.
- **Position**: Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1).
- **Scale**: Starts at 1. Goes from 0.01 to 20.
- **Top size**: Choices: Fit inside; Fill; Stretch; Actual size. Starts as Fit inside.

## Wires in

- [Background](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Foreground](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Mix Images](mix.md)
- [Stack Layers](stack.md)

## See it working

These templates use it. Open one and press play.

- **Logo fall with Infinite Zoom** (template): A letter that keeps falling into its own hole. Type another letter, or put a logo with a hole in it in place of the text.
- **Feedback tunnel** (template): A spinning star fed back into itself: a color-shifting tunnel with a glow.
- **VHS look** (template): A test card through tape wobble, color bleed, scanlines and grain. Put your clip in front of the analog node to use it.
