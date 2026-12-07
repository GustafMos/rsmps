# Vector Math

_Math & Utility_

Calculate with vectors (three numbers on one wire): add, subtract, scale, mix, normalize, cross and dot product, length, distance and rotation around an axis. Gives a vector and a number.

## How to use

1. It already works on its own. To feed it, wire three numbers into A.
2. Change Operation, Number and Angle in the panel until it does what you want. Number: Scale: what A is multiplied by. Mix: 0 = A, 1 = B.
3. Its outputs are Vector and Number: wire the ones you need into the nodes that use them.

## Settings

- **Operation**: Choices: Add A + B; Subtract A − B; Multiply A × B; Scale A by number; Mix A to B; Normalize A; Cross product; Rotate A around B; Length of A; Distance A to B; Dot product. Starts as Add A + B.
- **Number**: Scale: what A is multiplied by. Mix: 0 = A, 1 = B. Starts at 1. At least -1000000.
- **Angle**: Starts at 0 degrees. At least -1000000.

## Wires in

- [A](../wires/vector.md) _(optional)_: Three numbers (x, y, z), such as a position or a direction in 3D.
- [B](../wires/vector.md) _(optional)_: Three numbers (x, y, z), such as a position or a direction in 3D.

## Wires out

- [Vector](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Number](../wires/number.md): A single number.

## Connect next

- [Math](math.md)
- [Remap Range](remap.md)
- [Combine XYZ](combine-xyz.md)
