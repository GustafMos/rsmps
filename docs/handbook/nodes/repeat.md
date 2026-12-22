# Repeat

_Time_

Gives the animation wired into it a loop of its own, with its own length and speed, whatever the length of the project.

## How to use

1. Wire anything that moves into Image.
2. Set Loop length: it starts over every that many seconds. Speed changes how fast it moves; the loop length stays (Hold loop length, under Advanced settings).
3. With loops inside loops, this panel says when they line up and offers that length. Use one Repeat for each thing you want to loop on its own. Tick Keep running for things that should never start over. To keep running past the project's end, turn on Keep going in the bar at the bottom (or go live).
4. Music: set the project Length to the length of the song (or go live, where time keeps running) and put the looping pictures through Repeat.

## Needs to be wired

- **Image** _(needed)_: The animation to repeat.

## In more detail

Gives what you wire into it its own loop: its own length and speed, whatever the length of the project. Or never starts over at all.

## Settings

- **Loop length**: How many seconds until it starts over. Starts at 4 seconds. Goes from 0.1 to 3600.
- **Speed**: 1 = normal, 2 = twice as fast. Starts at 1. Goes from 0.05 to 16.
- **Keep running**: Never starts over: the animation just keeps going. A switch, off to start with.
- **Start at** _(advanced)_: Begin this many seconds into the animation. Starts at 0 seconds. Goes from -3600 to 3600.
- **Hold loop length** _(advanced)_: On: starts over every Loop length seconds at any speed. Off: a faster speed also starts over sooner. A switch, on to start with.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Make Loop](loop.md)
- [Loop Sync](loop-sync.md)
- [Time Remap](retime.md)
- [Time Offset](time-offset.md)
