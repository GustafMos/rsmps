# Time Offset

_Time_

Shift footage earlier or later in time. With Wrap on, what falls off one end comes back on the other so a loop stays a loop.

## How to use

1. Wire a picture into Image.
2. Change Offset and Wrap loop in the panel until it looks right. Offset: Positive shows footage from later on (the animation runs ahead); negative delays it.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Offset**: Positive shows footage from later on (the animation runs ahead); negative delays it. Starts at 0.5 seconds. Goes from -600 to 600.
- **Wrap loop**: A switch, on to start with.
- **Live delay** _(advanced)_: On a live source: By pictures counts drawn pictures, so the delay grows when the computer is slow. By the clock keeps the delay the same in seconds and gets choppier instead. Choices: By pictures; By the clock. Starts as By pictures.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Frame Array](frame-array.md)
- [Time Displace](time-displace.md)
