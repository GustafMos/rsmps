# MIDI to Numbers

_Math & Utility_

Turns the notes you play (or sing, through Audio to MIDI) into numbers: which note, how hard, whether a key is down, how many keys, and a knob.

## How to use

1. It already works on its own. To feed it, wire notes into MIDI.
2. Change Which note, Lowest note and Highest note in the panel until it does what you want. Lowest note: The note that gives From.
3. Its outputs are Note, Strength, Key down, Keys held and Knob: wire the ones you need into the nodes that use them.

## Settings

- **Which note**: Choices: Most recent; Highest held; Lowest held. Starts as Most recent.
- **Lowest note**: The note that gives From. Starts at 36. Goes from 0 to 126, whole numbers only.
- **Highest note**: The note that gives To. Starts at 84. Goes from 1 to 127, whole numbers only.
- **From**: Starts at 0. At least -1000000.
- **To**: Starts at 1. At least -1000000.
- **Glide ms**: Starts at 0. Goes from 0 to 2000.
- **Key down ms**: Starts at 5. Goes from 0 to 2000.
- **Key up ms**: Starts at 80. Goes from 0 to 5000.
- **CC number**: 1 = mod wheel, 7 = volume, 64 = sustain pedal. Starts at 1. Goes from 0 to 127, whole numbers only.

## Wires in

- [MIDI](../wires/midi.md) _(optional)_: Musical notes (MIDI).

## Wires out

- [Note](../wires/number.md): A single number.
- [Strength](../wires/number.md): A single number.
- [Key down](../wires/number.md): A single number.
- [Keys held](../wires/number.md): A single number.
- [Knob](../wires/number.md): A single number.

## Connect next

- [Envelope Follower](audio-level.md)
- [MIDI Trigger](midi-trigger.md)
- [Beat Detector](beat-detect.md)
