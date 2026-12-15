# Hold Frame

_Time_

Freezes the picture for as long as the Hold number is above 0.5, like a video that stutters.

## How to use

1. Wire a picture into Image.
2. Wire a number into Hold, for example a Random Bursts: the picture freezes every time the number goes up.
3. Or, with nothing wired into Hold, tick Hold and it stays on one moment (pick it with Hold the frame at).
4. Longest hold is how long a freeze can last before the picture moves on.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

A stutter: while the Hold number is above 0.5, the picture stops on the frame it had at the moment the number went above 0.5. When the number drops, the picture plays on. Wire Random Bursts into Hold for a glitchy freeze, or tick Hold to freeze it yourself.

## Settings

- **Hold**: Used when nothing is wired into Hold: freeze on the moment below. A switch, off to start with.
- **Hold the frame at**: Time in seconds of the frame to hold when Hold is ticked. Starts at 0 seconds. Goes from 0 to 36000.
- **Longest hold**: A freeze longer than this carries on playing from there. Starts at 1 seconds. Goes from 0.1 to 30.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Hold](../wires/number.md) _(optional)_: A single number.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Random Bursts](random-bursts.md)
- [Freeze Frame](freeze.md)
- [Time Offset](time-offset.md)
- [Digital Glitch](glitch.md)

## See it working

These templates use it. Open one and press play.

- **Build your own glitch** (template): A glitch made from small parts: split the colors, tear rows, pixelate patches, and let random bursts switch it on and off. Follow the numbers 1 to 5.
