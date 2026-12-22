# Clock

_Math & Utility_

Gives the project's loop as numbers you can wire into any setting.

## How to use

1. Add it. It needs no wires: it makes numbers by itself.
2. Wire Loop progress (0 to 1), Frame or Seconds into the settings you want to follow the loop.
3. Need the loop length, frame rate or project length? Tick "More numbers" to show them.

## In more detail

Gives the project's loop as numbers you can wire into any setting: progress through the loop, frame, seconds, and (when asked for) the loop length, frame rate and project length.

## Settings

- **More numbers**: Also gives the loop length, the frame rate and the length of the whole project. A switch, off to start with.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Loop progress (0..1)](../wires/number.md): A single number.
- [Frame](../wires/number.md): A single number.
- [Seconds](../wires/number.md): A single number.
- [Loop length (s)](../wires/number.md): A single number.
- [Frame rate](../wires/number.md): A single number.
- [Length (s)](../wires/number.md): A single number.

## Connect next

- [Keyframes](keyframes.md)
