# Remap Range

_Math & Utility_

Convert a number from one range to another, for example 0..1 to 0..360.

## How to use

1. Add it. It needs no wires: it makes a number by itself.
2. Change Number, From min and From max in the panel until it does what you want.
3. Use the Result output: wire it into the small socket beside any setting to make that setting follow it.

## Settings

- **Number**: Starts at 0.5. At least -1000000.
- **From min**: Starts at 0. At least -1000000.
- **From max**: Starts at 1. At least -1000000.
- **To min**: Starts at 0. At least -1000000.
- **To max**: Starts at 100. At least -1000000.
- **Clamp**: Stay inside the new range. A switch, on to start with.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Result](../wires/number.md): A single number.

## Connect next

- [Vector Math](vector-math.md)
- [Curve Remap](curve-remap.md)
- [Mix Colors](mix-color.md)
