# Combine Shapes

_Composite_

Cuts a second shape out of the first, joins them, or keeps only where they overlap. Works on any images by where they are see-through.

## How to use

1. Wire the shape you want to keep into Shape.
2. Wire the second shape, text or cutout into Cut with / join.
3. Pick Cut out, Join, Keep overlap or Keep non-overlap.

## Needs to be wired

- **Shape** _(needed)_: The shape (or any image with see-through parts) to start from.

## In more detail

Cuts one shape out of another, joins them, or keeps only where they overlap. Works on any two images by their transparency: two Shape nodes, text, a cutout. The second image is resampled to the size of the first.

## Settings

- **What to do**: Judged by where each image is solid or see-through (transparency). Choices: Cut out; Join; Keep overlap; Keep non-overlap. Starts as Cut out.

## Wires in

- [Shape](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Cut with / join](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Shape](shape.md)
- [Combine Masks](mask-combine.md)
- [SDF Combine](sdf-combine.md)
