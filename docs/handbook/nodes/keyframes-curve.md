# Curve Keyframes

_Math & Utility_

Animate a curve (the Master or a color curve of Curves) through a list of curves over the loop, each blended into the next.

## How to use

1. Wire the Curve output into Master (or another curve) of a Curves node. It already moves: a straight line into more contrast and back.
2. Tap the picture of a key in the panel to change its curve. The Key button beside a curve setting makes this node and adds keys for you.
3. Choose how one key turns into the next under Blend.

## Settings

- **Curve keys**: Set it in the panel and watch what changes.
- **Blend**: How one key turns into the next: eased, at an even speed, or a jump at the next key. Choices: Smooth; Linear; Hold. Starts as Smooth.
- **Repeats**: Starts at 1 cycles per loop, or per second (the unit button). Goes from 1 to 256, whole numbers only.
- **At the end**: When looping, the last curve blends back into the first. Choices: Follow project; Always loop; Never. Starts as Follow project.
- **Hue curves**: A switch, off to start with.

## Wires in

- [Position (0..1)](../wires/number.md) _(optional)_: A single number.

## Wires out

- [Curve](../wires/curve.md): A curve (the shape a Curves setting uses); Curve Keyframes makes one that changes over the loop.

## Connect next

- [Curves](curves.md)
- [Keyframes](keyframes.md)
- [Color Keyframes](keyframes-color.md)
