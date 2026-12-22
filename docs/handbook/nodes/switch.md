# Switch

_Composite_

Pick one of several images by number. The index wraps around, so it pairs well with Batch Item or Time numbers.

## How to use

1. It already works on its own. To feed it, wire a picture into Images.
2. Change Index in the panel until it looks right. Index: 0 = first wire. Past the last one it wraps back to the first; negative counts from the end.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Settings

- **Index**: 0 = first wire. Past the last one it wraps back to the first; negative counts from the end. Starts at 0. At least -100000.

## Wires in

- [Images](../wires/image.md) _(optional)_: A picture (one frame of a picture or video). Takes several wires.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Pick Layer](pick-layer.md)
