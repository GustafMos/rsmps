# Delay Value

_Math & Utility_

The number (or the vector) as it was a moment ago. Wire the same number through several delays to make things follow the leader.

## How to use

1. It already works on its own. To feed it, wire a number into Number.
2. Change Delay, Delay in and Loop with project in the panel until it does what you want. Loop with project: In a looping project the start borrows from the end. Turn off for live signals.
3. Its outputs are Number and Vector: wire the ones you need into the nodes that use them.

## Settings

- **Delay**: Starts at 0.25. Goes from 0 to 36000.
- **Delay in**: Choices: Seconds; Frames. Starts as Seconds.
- **Loop with project**: In a looping project the start borrows from the end. Turn off for live signals. A switch, on to start with.
- **Live delay** _(advanced)_: On a live source: By pictures counts drawn pictures, so the delay grows when the computer is slow. By the clock keeps the delay the same in seconds and gets choppier instead. Choices: By pictures; By the clock. Starts as By pictures.

## Wires in

- [Number](../wires/number.md) _(optional)_: A single number.
- [Vector](../wires/vector.md) _(optional)_: Three numbers (x, y, z), such as a position or a direction in 3D.

## Wires out

- [Number](../wires/number.md): A single number.
- [Vector](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.

## Connect next

- [Random](random.md)
- [Smooth](smooth.md)
- [Value](value.md)
