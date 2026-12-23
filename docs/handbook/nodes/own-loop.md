# Own Loop

_Time_

Inside a Loop Group: runs what is wired into it on the group's own loop.

## How to use

1. Select some nodes and choose Loop Group.
2. Set Loop length and Speed on the group.

## Settings

- **Type**: Choices: number; image; mask; palette; color; vector; motion; regions; camera; material; sdf; water; blast; body; face; model; terrain; track; blocks; crowd; ragdoll; path; sky; animal; letters; points; curve; plane; surface. Starts as number.
- **Loop length**: How many seconds until it starts over. Starts at 4 seconds. Goes from 0.1 to 3600.
- **Speed**: 1 = normal, 2 = twice as fast. Starts at 1. Goes from 0.05 to 16.
- **Keep running**: Never starts over: the animation just keeps going. A switch, off to start with.
- **Start at** _(advanced)_: Begin this many seconds into the animation. Starts at 0 seconds. Goes from -3600 to 3600.
- **Hold loop length** _(advanced)_: On: starts over every Loop length seconds at any speed. Off: a faster speed also starts over sooner. A switch, on to start with.

## Wires in

- [Value](../wires/number.md) _(optional)_: A single number.

## Wires out

- [Value](../wires/number.md): A single number.

## Connect next

- [Make Loop](loop.md)
- [Loop Sync](loop-sync.md)
- [Repeat](repeat.md)
