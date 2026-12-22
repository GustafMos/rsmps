# Audio to MIDI

_Synth & MIDI_

Listens to a single voice or instrument and turns what it plays into MIDI notes. Connect the microphone, then a synth.

## How to use

1. Wire a sound into Audio.
2. Change Gate level, Sensitivity and Lowest note in the panel until it does what you want. Gate level: Sounds quieter than this are ignored.
3. Use the MIDI output: wire it into a node that takes notes.

## Needs to be wired

- **Audio** _(needed)_: Wire a sound here.

## Settings

- **Gate level**: Sounds quieter than this are ignored. Starts at -45 dB. Goes from -80 to -10.
- **Sensitivity**: Higher accepts noisier, less clear tones; lower only accepts clean pitched sounds. Starts at 0.5. Goes from 0 to 1.
- **Lowest note**: Starts at 36. Goes from 24 to 100, whole numbers only.
- **Highest note**: Starts at 96. Goes from 40 to 108, whole numbers only.
- **Steadiness**: Higher holds the current note longer before changing (fewer flutters, slower response). Starts at 0.5. Goes from 0 to 1.
- **Snap to scale**: Choices: Off; Major; Minor; Pentatonic major; Pentatonic minor; Blues; Dorian; Harmonic minor. Starts as Off.
- **Key**: Choices: C; C#; D; D#; E; F; F#; G; G#; A; A#; B. Starts as C.
- **Pitch bend**: Send pitch bend for slides. A switch, off to start with.
- **MIDI channel**: Starts at 0. Goes from 0 to 15, whole numbers only.

## Wires in

- [Audio](../wires/audio.md) _(needed)_: Sound.

## Wires out

- [MIDI](../wires/midi.md): Musical notes (MIDI).

## Connect next

- [MIDI Device](midi-device.md)
- [MIDI Keyboard](midi-keyboard.md)
- [MIDI Transpose](midi-transpose.md)
