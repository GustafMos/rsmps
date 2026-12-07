# Transform Regions

_Detect & Track_

Makes the region boxes bigger, smaller, moved or a different shape.

## How to use

1. Wire regions into Regions to change.
2. Set Scale, padding or offset.
3. Wire the result into the node that uses the boxes.

## Needs to be wired

- **Regions to change** _(needed)_: The regions whose boxes you want to change.

## In more detail

Grows, shrinks, moves and reshapes the boxes of regions: scale them, add padding, offset them, force an aspect ratio, and keep them inside the frame.

## Settings

- **Scale**: 1 keeps the size, 1.5 is half again as big. Starts at 1. Goes from 0.05 to 10.
- **Grow each side by**: Fraction of the frame width/height added to every side; negative shrinks. Starts at 0 of the picture size (0 to 1). Goes from -0.5 to 0.5.
- **Move by**: Two numbers, starting at 0 and 0 of the picture size (0 to 1). Each goes from -1 to 1.
- **Force aspect**: 0 = leave. 1 = square, 1.78 = 16:9. Measured in image pixels, not frame fractions. Starts at 0. Goes from 0 to 10.
- **Aspect by**: Choices: Grow to fit; Shrink to fit. Starts as Grow to fit.
- **Keep in frame**: A switch, on to start with.

## Wires in

- [Regions to change](../wires/regions.md) _(needed)_: Areas found in the picture (such as faces or objects), each with a box.

## Wires out

- [Regions](../wires/regions.md): Areas found in the picture (such as faces or objects), each with a box.

## Connect next

- [Filter Regions](region-filter.md)
- [Effects On Regions](region-fx.md)
