# Split Layers

_Composite_

Splits an image into a foreground cutout and a background with the subject removed and filled in, ready for the Parallax node.

## How to use

1. Wire a picture into Image and a mask into Subject mask.
2. Change Shrink edge, Feather foreground and Decontaminate edge in the panel until it looks right. Shrink edge: Shrinks the foreground edge.
3. Its outputs are Foreground and Background: wire the ones you need into the nodes that use them.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.
- **Subject mask** _(needed)_: Wire a mask here.

## Settings

- **Shrink edge**: Shrinks the foreground edge. Starts at 0.5 pixels. Goes from 0 to 50.
- **Feather foreground**: Starts at 0.75 pixels. Goes from 0 to 50.
- **Decontaminate edge**: Starts at 0.6. Goes from 0 to 1.
- **Grow hole**: How far past the mask the background fill starts, so the subject halo is not smeared in. Starts at 4 pixels. Goes from 0 to 200.
- **Fill smoothness**: Starts at 0.5. Goes from 0 to 1.
- **Fill texture**: Starts at 0.7. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Subject mask](../wires/mask.md) _(needed)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Foreground](../wires/image.md): A picture (one frame of a picture or video).
- [Background](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Depth Slice](depth-slice.md)
- [Parallax](parallax.md)
- [Depth from Picture](depth-estimate.md)
