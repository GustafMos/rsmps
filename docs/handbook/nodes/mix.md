# Mix Images

_Composite_

Cross-fade between two images. If they differ in size, image B is stretched to the size of A.

## How to use

1. Wire a picture into A.
2. You can also wire a picture into B (optional).
3. Change Factor in the panel until it looks right. Factor: 0 = only A, 1 = only B. Wire a number (e.g. Animate) to fade over time.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **A** _(needed)_: Wire a picture here.

## Settings

- **Factor**: 0 = only A, 1 = only B. Wire a number (e.g. Animate) to fade over time. Starts at 0.5. Goes from 0 to 1.

## Wires in

- [A](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [B](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Merge](merge.md)
