# Make Loop

_Time_

Make any animation or video repeat without a visible jump: the start of the loop is cross-faded with the footage that comes after the end.

## How to use

1. Wire a picture into Image.
2. Change Crossfade and Curve in the panel until it looks right. Crossfade: Seconds at the start of the loop that fade in from the footage after the end. Longer = smoother but more ghosting.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Crossfade**: Seconds at the start of the loop that fade in from the footage after the end. Longer = smoother but more ghosting. Starts at 0.5 seconds. Goes from 0 to 30.
- **Curve**: Choices: Linear; Ease in; Ease out; Smooth. Starts as Smooth.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Loop Sync](loop-sync.md)
- [Repeat](repeat.md)
