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
- **Top size**: Choices: Fit; Fill; Stretch; 1:1. Starts as Fit.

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

- **Replace a screen** (template): A picture sticks to a surface in a handheld clip. Swap the clip for your video, put the Planar Track corners on the screen and press Track.
- **Paint out a passer-by** (template): Something crosses a wall and Paint Out removes it, using what other frames show there. Click the Before node to see it with the ball. Swap in your video and a mask that moves with the thing.
- **Build your own glitch** (template): A glitch made from small parts: split the colors, tear rows, pixelate patches, and let random bursts switch it on and off. Follow the numbers 1 to 5.
