# FM Synth

_Synth & MIDI_

Frequency-modulation synthesiser: bells, electric pianos, bass, brass and glassy pads from four sine operators.

## How to use

1. It already works on its own. To feed it, wire notes into MIDI.
2. Change Sound, Algorithm and Op 4 feedback in the panel until it sounds right.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Settings

- **Sound**: Choices: Custom; Electric piano; Bell; FM bass; Brass; Glass pad. Starts as Electric piano.
- **Algorithm**: Choices: 4 > 3 > 2 > 1; 2>1 + 4>3; 2, 3, 4 > 1; 3>2>1 + 4; Side by side; 3+4 > 2 > 1. Starts as 2>1 + 4>3.
- **Op 4 feedback**: Starts at 0. Goes from 0 to 1.
- **Pitch ratio**: Starts at 1. Goes from 0.25 to 16.
- **Level**: Output level. Starts at 0.85. Goes from 0 to 1.
- **Attack ms** _(advanced)_: Starts at 1. Goes from 0 to 3000.
- **Decay** _(advanced)_: Starts at 1.8 seconds. Goes from 0.01 to 10.
- **Sustain** _(advanced)_: Starts at 0.15. Goes from 0 to 1.
- **Release** _(advanced)_: Starts at 0.35 seconds. Goes from 0.01 to 10.
- **Pitch ratio**: Starts at 14. Goes from 0.25 to 16.
- **Level**: Strength of modulation. Starts at 0.22. Goes from 0 to 1.
- **Attack ms** _(advanced)_: Starts at 1. Goes from 0 to 3000.
- **Decay** _(advanced)_: Starts at 0.12 seconds. Goes from 0.01 to 10.
- **Sustain** _(advanced)_: Starts at 0. Goes from 0 to 1.
- **Release** _(advanced)_: Starts at 0.1 seconds. Goes from 0.01 to 10.
- **Pitch ratio**: Starts at 1. Goes from 0.25 to 16.
- **Level**: Strength of modulation. Starts at 0.55. Goes from 0 to 1.
- **Attack ms** _(advanced)_: Starts at 1. Goes from 0 to 3000.
- **Decay** _(advanced)_: Starts at 2.5 seconds. Goes from 0.01 to 10.
- **Sustain** _(advanced)_: Starts at 0.1. Goes from 0 to 1.
- **Release** _(advanced)_: Starts at 0.4 seconds. Goes from 0.01 to 10.
- **Pitch ratio**: Starts at 1. Goes from 0.25 to 16.
- **Level**: Strength of modulation. Starts at 0.32. Goes from 0 to 1.
- **Attack ms** _(advanced)_: Starts at 1. Goes from 0 to 3000.
- **Decay** _(advanced)_: Starts at 0.9 seconds. Goes from 0.01 to 10.
- **Sustain** _(advanced)_: Starts at 0.05. Goes from 0 to 1.
- **Release** _(advanced)_: Starts at 0.3 seconds. Goes from 0.01 to 10.
- **Velocity** _(advanced)_: Starts at 0.6. Goes from 0 to 1.
- **Notes at once** _(advanced)_: Starts at 8. Goes from 1 to 12, whole numbers only.
- **Volume**: Starts at -10 dB. Goes from -60 to 6.

## Wires in

- [MIDI](../wires/midi.md) _(optional)_: Musical notes (MIDI).

## Wires out

- [Audio](../wires/audio.md): Sound.

## Connect next

- [Synth](synth.md)
- [Bass](bass.md)
- [MIDI Device](midi-device.md)
