# Arena Walker

_Game_

Moves your hero around a top-down field with the stick or arrow keys.

## How to use

1. Wire a Controller's Steer into Left / right and its Gas into Up / down.
2. Wire Position into a Horde (Chase this), an Auto Attack (From) and a Draw Arena (Hero).
3. To make the hero stop when the game is over, wire a Health's Dead through a From last frame into Slow down.

## Needs to be wired

- **Left / right** _(needed)_: Wire a Controller's Steer: left and right.
- **Up / down** _(needed)_: Wire a Controller's Gas: up and down.

## In more detail

A hero that walks around a big open field, seen from above. Wire a Controller into it and it moves where the stick points. It stops at the edge of the field. Its Position tells Horde where to chase and Draw Arena where to look.

## Settings

- **Speed**: How fast the hero walks, in steps per second. Starts at 6. Goes from 1 to 20.
- **Field size**: How far from the middle the hero can walk, in steps. Starts at 60. Goes from 10 to 300.
- **Advanced outputs**: Shows Facing on the node. A switch, off to start with.

## Wires in

- [Left / right](../wires/number.md) _(optional)_: A single number.
- [Up / down](../wires/number.md) _(optional)_: A single number.
- [Slow down](../wires/number.md) _(optional)_: A single number.

## Wires out

- [Position](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Facing](../wires/number.md): A single number.

## Connect next

- [Controller](game-controller.md)
- [Horde](horde.md)
- [Draw Arena](arena-view.md)
- [Health](health.md)

## See it working

These templates use it. Open one and press play.

- **Swarm Night** (template): Survive the swarm: walk a dark glowing field while waves of enemies close in, your weapon fires by itself, and gems you collect make you stronger.
