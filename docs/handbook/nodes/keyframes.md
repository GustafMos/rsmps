# Keyframes

_Math & Utility_

Draw an animation as a curve with keyframes: steps, straight lines, smooth splines or bezier handles. Repeats whole times per loop.

## How to use

1. It already works on its own. To feed it, wire a number into Position (0..1).
2. Change Curve, Curve 2 and Curve 3 in the panel until it does what you want.
3. Its outputs are Number, Number 2, Number 3, Number 4, Number 5, Number 6, Number 7 and Number 8: wire the ones you need into the nodes that use them.
4. Right-click it (or tap More) and choose "Split into one node per setting" to give each curve its own node. Select several Keyframes nodes and choose "Merge keyframes" to join them again. Nothing changes in the picture.

## In more detail

Draw an animation as a curve with keyframes: steps, straight lines, smooth splines or bezier handles. Repeats whole times per loop. Wire a number into Position to use the curve as a shaping function instead of time.

## Settings

- **Curve**: A curve you draw over the length of the loop.
- **Curve 2**: A curve you draw over the length of the loop.
- **Curve 3**: A curve you draw over the length of the loop.
- **Curve 4**: A curve you draw over the length of the loop.
- **Curve 5**: A curve you draw over the length of the loop.
- **Curve 6**: A curve you draw over the length of the loop.
- **Curve 7**: A curve you draw over the length of the loop.
- **Curve 8**: A curve you draw over the length of the loop.
- **Curve count** _(advanced)_: The Key button adds one curve (and one Number output) for each setting it animates here. Starts at 1. Goes from 1 to 8, whole numbers only.
- **Repeats**: How many times the whole curve plays: in one project loop (whole numbers), or per second (any fraction, so it can be slower than the loop). Starts at 1 cycles per loop, or per second (the unit button). Goes from 1 to 256, whole numbers only.
- **Multiply**: Starts at 1. At least -1000000.
- **Add**: Starts at 0. At least -1000000.
- **At the end**: Choices: Follow project; Always loop; Never. Starts as Follow project.

## Wires in

- [Position (0..1)](../wires/number.md) _(optional)_: A single number.

## Wires out

- [Number](../wires/number.md): A single number.
- [Number 2](../wires/number.md): A single number.
- [Number 3](../wires/number.md): A single number.
- [Number 4](../wires/number.md): A single number.
- [Number 5](../wires/number.md): A single number.
- [Number 6](../wires/number.md): A single number.
- [Number 7](../wires/number.md): A single number.
- [Number 8](../wires/number.md): A single number.

## Connect next

- [Curve Remap](curve-remap.md)
- [Motion Path](keyframes-xy.md)
- [Color Keyframes](keyframes-color.md)

## See it working

These templates use it. Open one and press play.

- **Picture from cloud** (template): A colorful orb gathers out of soft cloud over a dark sky, rests, and drifts apart again. Put your picture in its place.
- **Hand-drawn title** (template): A handwritten word that draws itself over a soft background, then holds. Draw your own on The word; Writing speed sets the timing.
