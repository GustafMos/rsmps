# Motion Path

_Math & Utility_

Move a point along a path over the loop: either two keyframe curves (x and y) or a smooth spline through a list of points. Outputs the position, the direction of travel and the speed.

## How to use

1. It already works on its own. To feed it, wire a number into Position (0..1).
2. Change Path from, Close the path and X over the loop in the panel until it does what you want. Close the path: The last point flows back to the first.
3. Its outputs are X, Y, Direction (degrees), Speed and Position XY: wire the ones you need into the nodes that use them.

## Settings

- **Path from**: Choices: Spline through points; Two curves. Starts as Spline through points.
- **Points**: List of [x, y] pairs, traveled in order and evenly timed.
- **Close the path**: The last point flows back to the first. A switch, on to start with.
- **X over the loop**: A curve you draw over the length of the loop.
- **Y over the loop**: A curve you draw over the length of the loop.
- **Laps**: Starts at 1 cycles per loop, or per second (the unit button). Goes from 1 to 256, whole numbers only.
- **At the end**: Choices: Follow project; Always loop; Never. Starts as Follow project.

## Wires in

- [Position (0..1)](../wires/number.md) _(optional)_: A single number.

## Wires out

- [X](../wires/number.md): A single number.
- [Y](../wires/number.md): A single number.
- [Direction (degrees)](../wires/number.md): A single number.
- [Speed](../wires/number.md): A single number.
- [Position XY](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.

## Connect next

- [Keyframes](keyframes.md)
- [LFO](animate.md)
- [Combine XYZ](combine-xyz.md)
