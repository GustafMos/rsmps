# Loop Sync

_Time_

Makes a clip or animation fit the project loop, so it plays a whole number of times per loop and comes back to its first frame exactly when the loop starts over.

## How to use

1. Easiest: select the video and press "Fit to the loop". It adds this node, wires it and fills in the clip length for you.
2. By hand: wire the clip or animation into Image and type its length in Clip length.
3. Choose Cycles, and Fit: Stretch (changes its speed), Crossfade (keeps its speed and fades the ends) or Ping-pong (forward, then back).
4. Repeat gives something its own loop. Loop Sync makes it follow the project loop.

## Needs to be wired

- **Image** _(needed)_: The clip or animation to fit to the loop.

## In more detail

Makes a clip or animation fit the project loop: it plays a whole number of times per loop and is back at its first frame exactly when the loop starts over. Repeat gives something its own loop; Loop Sync makes it follow the project loop.

## Settings

- **Clip length**: How long the clip or animation lasts on its own. A node only knows what is wired to it, so type it here, or use "Fit to the loop" on the video, which fills it in. Starts at 4 seconds. Goes from 0.1 to 3600.
- **Cycles**: How many times it plays in each project loop. Whole numbers only. Starts at 1 cycles per loop, or per second (the unit button). Goes from 1 to 64.
- **Fit**: Stretch: changes its speed so the whole clip always fits the loop. Crossfade: it keeps its speed, and the start of each round fades in from the footage after the end. Ping-pong: it plays forward, then backwards. Choices: Stretch; Crossfade; Ping-pong. Starts as Stretch.
- **Crossfade**: Seconds at the start of each round that fade in from the footage after its end. Shortened when the clip is not long enough. Starts at 0.5 seconds. Goes from 0 to 30.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Repeat](repeat.md)
- [Make Loop](loop.md)
- [Time Remap](retime.md)
