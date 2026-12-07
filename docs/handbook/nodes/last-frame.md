# From last frame

_Game_

Passes a value on one frame late, so you can wire a result back into the thing that made it.

## How to use

1. Wire the value you want to feed back (for example a Lap Counter's Finished) into Value.
2. Wire this node's Value into the place it should affect (for example a Drive's Stop). That wire may close a loop: this node makes it allowed.
3. Pick what kind of value it is (Number, Position, Motion or Crowd). Set the Start value for the very first frame.

## Needs to be wired

- **Value** _(needed)_: Wire in the value to hand back a frame later.

## In more detail

Gives what was wired in, one frame later. Use it to let something affect what came before it: the horde hurts the player, the finish line stops the car. It is what lets a wire loop back.

## Settings

- **Kind of value**: What you wire through: a number, a position (3 numbers), a motion (a position and turn, from Drive or Physics) or a crowd (enemies or hits of a swarm game). Choices: Number; Position; Motion; Crowd. Starts as Number.
- **Start value**: What comes out on the first frame, after Stop, and after going back in time. (A Motion starts at the origin, facing forward.) Starts at 0. At least -1000000.

## Wires in

- [Value](../wires/number.md) _(optional)_: A single number.

## Wires out

- [Value](../wires/number.md): A single number.

## Connect next

- [Lap Counter](lap-counter.md)
- [Drive](drive.md)

## See it working

These templates use it. Open one and press play.

- **Trippy Kart** (template): A neon kart race: drive the twisty road, grab the rainbow gems and finish 3 laps.
- **Burrow** (template): A dig-and-build side view: walk the hills, dig down into caves for glowing crystals, and build steps back up.
- **Swarm Night** (template): Survive the swarm: walk a dark glowing field while waves of enemies close in, your weapon fires by itself, and gems you collect make you stronger.
