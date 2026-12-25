# Curve Remap

_Math & Utility_

Reshape any number with a drawn curve: a number goes in, the curve decides what comes out. Good for loudness to height, or any non-straight response.

## How to use

1. Add it. It needs no wires: it makes a number by itself.
2. Change Number in, Curve start and Input at curve end in the panel until it does what you want.
3. Use the Number output: wire it into the small socket beside any setting to make that setting follow it.

## Settings

- **Number in**: Starts at 0.5. At least -1000000.
- **Curve start**: Starts at 0. At least -1000000.
- **Input at curve end**: Starts at 1. At least -1000000.
- **Curve**: A curve you draw over the length of the loop.
- **Clamp ends**: Hold the end values outside the input range. A switch, on to start with.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Number](../wires/number.md): A single number.

## Connect next

- [Keyframes](keyframes.md)
- [Motion Path](keyframes-xy.md)
- [MIDI Trigger](midi-trigger.md)

## See it working

These templates use it. Open one and press play.

- **Fall through pictures** (template): Scroll down and fall through your pictures: cloud gathers, each turns sharp, and you fly through it into the next.
- **Live portfolio page** (template): A whole portfolio website you fall through: your name, your projects over the moving pictures, a page for each, a drifting index and an About page. Press Export website.
- **Two faces** (template): A website where a cloud of soft discs turns from one of your pictures into the next as you scroll. Press Export website.
