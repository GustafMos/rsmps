# Arpeggiator

_Synth & MIDI_

Plays the notes you hold one after another as a pattern, in time with the tempo.

## How to use

1. Wire notes into MIDI.
2. Change Tempo BPM, Speed and Pattern in the panel until it does what you want.
3. Use the MIDI output: wire it into a node that takes notes.

## Needs to be wired

- **MIDI** _(needed)_: Wire notes here.

## Settings

- **Tempo BPM**: Starts at 120. Goes from 30 to 300.
- **Speed**: Choices: Quarter notes; Eighth notes; Eighth triplets; Sixteenth notes; Sixteenth triplets; Thirty-second notes. Starts as Eighth notes.
- **Pattern**: Choices: Up; Down; Up and down; Random; As played. Starts as Up.
- **Octave range**: Starts at 1. Goes from 1 to 4, whole numbers only.
- **Note length**: Starts at 0.6. Goes from 0.05 to 1.

## Wires in

- [MIDI](../wires/midi.md) _(needed)_: Musical notes (MIDI).

## Wires out

- [MIDI](../wires/midi.md): Musical notes (MIDI).

## Connect next

- [Drum Machine](drum-machine.md)
