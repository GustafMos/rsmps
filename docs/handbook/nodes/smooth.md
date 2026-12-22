# Smooth

_Math & Utility_

Glide toward a number (or a vector, each of its three numbers on its own) instead of jumping to it, so stepped values (MIDI notes, loudness, sliders) do not make things teleport.

## How to use

1. It already works on its own. To feed it, wire a number into Number.
2. Change Style, Rise time and Fall time in the panel until it does what you want. Rise time: Seconds to cover about 63% of an upward jump. 0 = instant.
3. Its outputs are Number and Vector: wire the ones you need into the nodes that use them.

## In more detail

Glide toward a number (or a vector, each of its three numbers on its own) instead of jumping to it, so stepped values (MIDI notes, loudness, sliders) do not make things teleport. Looks at the recent past of the number, so it needs no stored state.

## Settings

- **Style**: Choices: Ease; Average over time; Spring; Limit speed of change. Starts as Ease.
- **Rise time**: Seconds to cover about 63% of an upward jump. 0 = instant. Starts at 0.2 seconds. Goes from 0 to 600.
- **Fall time**: Same for downward jumps. 0 = instant. Starts at 0.2 seconds. Goes from 0 to 600.
- **Average over**: 0 = no smoothing. Starts at 0.2 seconds. Goes from 0 to 600.
- **Stiffness**: Natural speed of the spring in swings per second. Higher = snappier. Starts at 2 Hz. Goes from 0.05 to 100.
- **Bounce**: 0 = settles without overshoot, 1 = wobbles for a long time. Starts at 0. Goes from 0 to 1.
- **Max rise rate**: 0 = no limit. Starts at 1. At least 0.
- **Max fall rate**: 0 = no limit. Starts at 1. At least 0.
- **Look back**: How far into the past to follow. Jumps bigger than rate × this are caught up instantly. Starts at 2 seconds. Goes from 0.1 to 600.
- **Shortest turn**: For angles: glides across the wrap point instead of spinning backwards through the whole circle. A switch, off to start with.
- **Full circle**: Starts at 360. At least 0.
- **Loop with project**: In a looping project the past of the first frames comes from the end, so exports loop cleanly. Live signals do not loop: turn off for MIDI/audio. A switch, on to start with.
- **Live delay** _(advanced)_: On a live source: By pictures counts drawn pictures, so the delay grows when the computer is slow. By the clock keeps the delay the same in seconds and gets choppier instead. Choices: By pictures; By the clock. Starts as By pictures.

## Wires in

- [Number](../wires/number.md) _(optional)_: A single number.
- [Vector](../wires/vector.md) _(optional)_: Three numbers (x, y, z), such as a position or a direction in 3D.

## Wires out

- [Number](../wires/number.md): A single number.
- [Vector](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.

## Connect next

- [Delay Value](delay-value.md)
- [Keyframes](keyframes.md)
- [Motion Path](keyframes-xy.md)
