# Regions To Mask

_Detect & Track_

Makes a black and white mask that is white inside the regions, so any effect can be limited to them.

## How to use

1. Wire your picture into Picture (size only): only its size is used.
2. Wire regions into Regions (boxes).
3. Wire the Mask output into the Mask socket of any effect node.

## Needs to be wired

- **Picture (size only)** _(needed)_: Only its size is used, so the mask fits the picture.
- **Regions (boxes)** _(needed)_: The boxes that become white in the mask.

## In more detail

Draws the regions as a mask (white inside). Plug the mask into the Mask socket of ANY effect node to apply that effect only to the tracked parts of the image.

## Settings

- **Shape**: Choices: Rectangle; Rounded rectangle; Ellipse; Object shape (Follows the real outline of each thing, when the regions have one (Blob Tracker and Regions From Mask make them). A region with no outline stays a rectangle). Starts as Rectangle.
- **Corner radius**: Starts at 24 pixels. Goes from 0 to 500.
- **Feather**: Softens the edge. For a rectangle it is centered on the box edge. Starts at 0 pixels. Goes from 0 to 300.
- **First N**: 0 = all. Starts at 0. Goes from 0 to 64, whole numbers only.
- **Invert**: A switch, off to start with.

## Wires in

- [Picture (size only)](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Regions (boxes)](../wires/regions.md) _(needed)_: Areas found in the picture (such as faces or objects), each with a box.

## Wires out

- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Effects On Regions](region-fx.md)
- [Detect Motion](detect-motion.md)
- [Tracker](track.md)
