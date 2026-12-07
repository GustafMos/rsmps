# Freeze Frame

_Time_

Hold one moment of the footage for the whole project, like a still photo taken from a video or animation.

## How to use

1. Wire a picture into Image.
2. Change Freeze at in the panel until it looks right. Freeze at: Time in seconds of the frame to hold.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Freeze at**: Time in seconds of the frame to hold. Starts at 0 seconds. Goes from 0 to 36000.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Cache / Bake](cache.md)
- [Frame Echo](echo.md)
- [Frame Array](frame-array.md)
