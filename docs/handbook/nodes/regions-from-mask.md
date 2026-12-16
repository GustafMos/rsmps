# Regions From Mask

_Detect & Track_

Turns every separate white area of a mask into a region (a box you can track and decorate).

## How to use

1. Wire any mask into Mask (white parts): a subject cut-out, a color key, a painted mask.
2. Wire Regions into Track, then into Effects On Regions or Region Overlay.

## Needs to be wired

- **Mask (white parts)** _(needed)_: The mask whose white areas become regions.

## In more detail

Turns any mask into regions: every separate white island becomes a region with a box. This makes every mask node (subject, color key, painted mask...) a detector you can track and decorate.

## Settings

- **Threshold**: Mask values above this count as inside. Starts at 0.5. Goes from 0.01 to 0.99.
- **Label**: Text, starting as "mask".
- **Smallest region**: Ignore regions whose box covers less than this percentage of the frame. Starts at 0.05 percent. Goes from 0 to 100.
- **Largest region**: Ignore regions whose box covers more than this percentage of the frame. Starts at 60 percent. Goes from 0 to 100.
- **Most regions**: Starts at 8. Goes from 1 to 64, whole numbers only.
- **Join distance**: Regions closer than this are joined. Regions whose gap is smaller than this (fraction of the frame size) become one. Starts at 0.02 of the picture size (0 to 1). Goes from 0 to 0.5.
- **Box padding**: Grow every box by this fraction of the frame size. Starts at 0.01 of the picture size (0 to 1). Goes from 0 to 0.5.
- **Order**: Choices: Best match first; Largest first; Left to right; Top to bottom. Starts as Best match first.

## Wires in

- [Mask (white parts)](../wires/mask.md) _(needed)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Regions](../wires/regions.md): Areas found in the picture (such as faces or objects), each with a box.

## Connect next

- [Tracker](track.md)
- [Effects On Regions](region-fx.md)
- [Blob Tracker](detect-blobs.md)
