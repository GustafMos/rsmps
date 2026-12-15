# MIDI Device

_Synth & MIDI_

Notes from a connected MIDI keyboard or controller.

## How to use

1. Add it. It needs no wires: it makes notes by itself.
2. Pick the device in MIDI device. Change Channel and Transpose in the panel until it does what you want. Channel: 0 = all.
3. Use the MIDI output: wire it into a node that takes notes.

## Settings

- **MIDI device**: Leave on "All devices" to listen to every connected MIDI input. A device chosen from the ones connected to this computer.
- **Channel**: 0 = all. Starts at 0. Goes from 0 to 16, whole numbers only.
- **Transpose**: Starts at 0 semitones. Goes from -48 to 48, whole numbers only.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [MIDI](../wires/midi.md): Musical notes (MIDI).

## Connect next

- [MIDI Keyboard](midi-keyboard.md)
- [Audio to MIDI](audio-to-midi.md)
- [FM Synth](fm-synth.md)
