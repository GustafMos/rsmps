# Polygon Mask

_Curves & Paths_

Turns an outline you tap on the picture into a mask: inside the outline is kept, outside is hidden.

## How to use

1. Select this node and tap the picture to place point 1, 2, 3 and so on. Each point joins the one before, and the last one joins back to point 1.
2. Drag a point to move it. Choose Sharp corners for straight edges or Smooth for a rounded outline.
3. Use Feather for a soft edge, Softness for how gradual it fades, and Grow / shrink to move the edge.
4. Plug the Mask output into the Mask socket of any effect to change only that part of the picture.

## In more detail

Tap points on the picture to outline anything, and the outline becomes a mask. Soften the edge, grow or shrink it, or flip it.

## Settings

- **Points**: List of [x, y] pairs from 0 to 1, in order around the shape. Tap the picture to place them instead of typing.
- **Corners**: Choices: Sharp; Smooth. Starts as Sharp.
- **Feather**: Width of the soft edge. Starts at 0 pixels. Goes from 0 to 1000.
- **Softness**: 0 fades in a straight ramp, 1 fades gently at both ends. Only matters with Feather. Starts at 0.5. Goes from 0 to 1.
- **Grow / shrink**: Positive grows the shape, negative shrinks it. Starts at 0 pixels. Goes from -1000 to 1000.
- **Invert**: A switch, off to start with.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Path](../wires/path.md) _(optional)_: A curve or route through space (drawn on the picture or a 3D path) that things can follow.

## Wires out

- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Shape Mask](shape-mask.md)
- [Draw Path](draw-path.md)
