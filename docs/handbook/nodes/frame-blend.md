# Frame Blend

_Time_

Motion-blur style smoothing: averages each frame with its neighbors in time. In a looping project the neighbors wrap around the loop.

## How to use

1. Wire a picture into Image.
2. Change Frames each side and Weighting in the panel until it looks right. Frames each side: How many frames before and after are mixed in.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Frames each side**: How many frames before and after are mixed in. Starts at 2. Goes from 0 to 8, whole numbers only.
- **Weighting**: Choices: Center-weighted; Even. Starts as Center-weighted.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Frame Echo](echo.md)
- [Frame Array](frame-array.md)
- [Frame Interleave](frame-interleave.md)
