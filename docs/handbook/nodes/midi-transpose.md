# MIDI Transpose

_Synth & MIDI_

Shifts notes up or down, and can snap them to a musical scale.

## How to use

1. Wire notes into MIDI.
2. Change Semitones, Octaves and Snap to scale in the panel until it does what you want.
3. Use the MIDI output: wire it into a node that takes notes.

## Needs to be wired

- **MIDI** _(needed)_: Wire notes here.

## Settings

- **Semitones**: Starts at 0 semitones. Goes from -24 to 24, whole numbers only.
- **Octaves**: Starts at 0. Goes from -4 to 4, whole numbers only.
- **Snap to scale**: Choices: Off; Major; Minor; Pentatonic major; Pentatonic minor; Blues; Dorian; Harmonic minor. Starts as Off.
- **Key**: Choices: C; C#; D; D#; E; F; F#; G; G#; A; A#; B. Starts as C.

## Wires in

- [MIDI](../wires/midi.md) _(needed)_: Musical notes (MIDI).

## Wires out

- [MIDI](../wires/midi.md): Musical notes (MIDI).

## Connect next

- [Audio to MIDI](audio-to-midi.md)
- [MIDI Keyboard](midi-keyboard.md)
- [Sampler](sampler.md)
