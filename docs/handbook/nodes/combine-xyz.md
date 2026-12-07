# Combine XYZ

_Math & Utility_

Bundle three numbers into one vector wire. Wire it into the vector socket of a position, rotation or any other X / Y / Z group of settings instead of dragging three wires.

## How to use

1. Add it. It needs no wires: it makes three numbers by itself.
2. Change X, Y and Z in the panel until it does what you want.
3. Use the Vector output: wire it into a node that takes three numbers.

## Settings

- **X**: Starts at 0. At least -1000000.
- **Y**: Starts at 0. At least -1000000.
- **Z**: Starts at 0. At least -1000000.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Vector](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.

## Connect next

- [Vector](vector.md)
- [Combine Color](combine-color.md)
- [Separate XYZ](separate-xyz.md)
