# Shape Mask

_Mask_

A rectangle or ellipse mask with rotation, rounded corners and a feathered edge.

## How to use

1. It already works on its own. To feed it, wire a picture into Size from.
2. Change Shape, Center and Size in the panel until it does what you want. Size: Width and height as a fraction of the frame.
3. Use the Mask output: wire it into the Mask socket of an effect to limit where it works.

## Settings

- **Shape**: Choices: Rectangle; Ellipse. Starts as Rectangle.
- **Center**: Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1).
- **Size**: Width and height as a fraction of the frame. Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1). Each goes from 0 to 4.
- **Rotation**: Starts at 0 degrees. Goes from -180 to 180.
- **Corner radius**: Starts at 0 pixels. Goes from 0 to 2000.
- **Feather**: Starts at 0 pixels. Goes from 0 to 1000.
- **Invert**: A switch, off to start with.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Gradient Mask](gradient-mask.md)
- [Feather Mask](mask-feather.md)
- [Dilate / Erode](mask-grow.md)

## See it working

These templates use it. Open one and press play.

- **Paint out a passer-by** (template): Something crosses a wall and Paint Out removes it, using what other frames show there. Click the Before node to see it with the ball. Swap in your video and a mask that moves with the thing.
- **Picture from cloud** (template): A colorful orb gathers out of soft cloud over a dark sky, rests, and drifts apart again. Put your picture in its place.
