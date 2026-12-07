# Mix Colors

_Math & Utility_

Blend between two colors. Wire a number into Factor to fade over time.

## How to use

1. Add it. It needs no wires: it makes a color by itself.
2. Change Color A, Color B and Factor in the panel until it does what you want. Factor: 0 = A, 1 = B.
3. Use the Color output: wire it into a node that takes a color.

## Settings

- **Color A**: A color, starting at #000000.
- **Color B**: A color, starting at #ffffff.
- **Factor**: 0 = A, 1 = B. Starts at 0.5. Goes from 0 to 1.
- **Blend in**: Choices: Perceptual; Plain RGB; Light-accurate. Starts as Perceptual.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Color](../wires/color.md): One color.

## Connect next

- [Color Keyframes](keyframes-color.md)
- [Vector Math](vector-math.md)
- [Combine Color](combine-color.md)
