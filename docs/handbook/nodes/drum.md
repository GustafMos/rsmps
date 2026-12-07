# Basic Drums

_Synth & MIDI_

A minimal drum voice set (no sequencer; see Drum Machine for that): kick, snare and hi-hats, played by MIDI notes (kick 35-36, snare 37-40, hats 42, 44, 46).

## How to use

1. It already works on its own. To feed it, wire notes into MIDI.
2. Change Pitch, Length and Tone in the panel until it sounds right.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Settings

- **Pitch**: Starts at 52 Hz. Goes from 30 to 120.
- **Length**: Starts at 0.4 seconds. Goes from 0.1 to 1.2.
- **Tone**: Starts at 190 Hz. Goes from 100 to 400.
- **Length**: Starts at 0.2 seconds. Goes from 0.05 to 0.8.
- **Closed length**: Starts at 0.05 seconds. Goes from 0.01 to 0.3.
- **Open length**: Starts at 0.35 seconds. Goes from 0.1 to 1.2.
- **Volume**: Starts at -6 dB. Goes from -60 to 6.

## Wires in

- [MIDI](../wires/midi.md) _(optional)_: Musical notes (MIDI).

## Wires out

- [Audio](../wires/audio.md): Sound.

## Connect next

- [Drum Machine](drum-machine.md)
- [Sampler](sampler.md)
