# Vector

_Math & Utility_

Three numbers (X, Y, Z) on one wire: a position, a rotation, a scale. One wire into a vector socket sets all three settings at once.

## How to use

1. Add it. It needs no wires: it makes three numbers by itself.
2. Change X, Y and Z in the panel until it does what you want.
3. Use the Vector output: wire it into a node that takes three numbers.

## Settings

- **X**: Starts at 0. At least -1000000.
- **Y**: Starts at 0. At least -1000000.
- **Z**: Starts at 0. At least -1000000.
- **Multiply all by**: Scales X, Y and Z together. Wire a number here to fade or animate the whole vector. Starts at 1. At least -1000000.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Vector](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.

## Connect next

- [Combine XYZ](combine-xyz.md)
- [Separate XYZ](separate-xyz.md)
- [Vector Math](vector-math.md)
