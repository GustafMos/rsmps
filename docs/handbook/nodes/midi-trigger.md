# Note Pulse

_Math & Utility_

Gives a pulse every time a note starts: rises fast, then falls away. Great for bounces and flashes on each beat or note.

## How to use

1. It already works on its own. To feed it, wire notes into MIDI.
2. Change Rise ms, Fall ms and Held level in the panel until it does what you want. Held level: 0 = a short pulse even if the key stays down.
3. Use the Pulse output: wire it into the small socket beside any setting to make that setting follow it.

## Settings

- **Rise ms**: Starts at 5. Goes from 0 to 2000.
- **Fall ms**: Starts at 250. Goes from 1 to 5000.
- **Held level**: 0 = a short pulse even if the key stays down. Starts at 0. Goes from 0 to 1.
- **Fade out ms**: Fade-out time after the key is released. Starts at 150. Goes from 1 to 5000.
- **Velocity**: Harder notes give bigger pulses. A switch, on to start with.
- **From**: Starts at 0. At least -1000000.
- **To**: Starts at 1. At least -1000000.

## Wires in

- [MIDI](../wires/midi.md) _(optional)_: Musical notes (MIDI).

## Wires out

- [Pulse](../wires/number.md): A single number.

## Connect next

- [Beat Detect](beat-detect.md)
- [MIDI to Numbers](midi-value.md)
- [Animate](animate.md)
