# Synth

_Synth & MIDI_

A playable synthesiser: two oscillators, a resonant filter, an envelope and thick unison voices. Connect MIDI to it.

## How to use

1. It already works on its own. To feed it, wire notes into MIDI.
2. Change Wave, Wave and Oscillator 1 ... 2 in the panel until it sounds right.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Settings

- **Wave**: Choices: Sine; Triangle; Saw; Square; Pulse. Starts as Saw.
- **Wave**: Choices: Sine; Triangle; Saw; Square; Pulse. Starts as Saw.
- **Pitch offset** _(advanced)_: Starts at 0 semitones. Goes from -24 to 24, whole numbers only.
- **Detune** _(advanced)_: In cents. Starts at 8. Goes from -100 to 100.
- **Oscillator 1 ... 2**: Starts at 0.5. Goes from 0 to 1.
- **Pulse width** _(advanced)_: Starts at 0.5. Goes from 0.05 to 0.95.
- **Noise** _(advanced)_: Starts at 0. Goes from 0 to 1.
- **Unison voices**: Starts at 1. Goes from 1 to 5, whole numbers only.
- **Unison detune** _(advanced)_: In cents. Starts at 14. Goes from 0 to 60.
- **Stereo spread** _(advanced)_: Starts at 0.7. Goes from 0 to 1.
- **Attack**: Starts at 0.01 seconds. Goes from 0.001 to 5.
- **Decay**: Starts at 0.3 seconds. Goes from 0.001 to 5.
- **Sustain**: Starts at 0.7. Goes from 0 to 1.
- **Release**: Starts at 0.3 seconds. Goes from 0.001 to 10.
- **Cutoff**: Starts at 5000 Hz. Goes from 20 to 20000.
- **Resonance**: Starts at 0.2. Goes from 0 to 1.
- **Env octaves**: Envelope amount, in octaves. Starts at 0. Goes from -6 to 6.
- **Filter decay** _(advanced)_: Starts at 0.4 seconds. Goes from 0.001 to 5.
- **Filter sustain** _(advanced)_: Starts at 0.2. Goes from 0 to 1.
- **Glide** _(advanced)_: Starts at 0 seconds. Goes from 0 to 2.
- **Max notes at once** _(advanced)_: Starts at 8. Goes from 1 to 16, whole numbers only.
- **Pitch bend range** _(advanced)_: Starts at 2 semitones. Goes from 0 to 24, whole numbers only.
- **Volume**: Starts at -9 dB. Goes from -60 to 6.

## Wires in

- [MIDI](../wires/midi.md) _(optional)_: Musical notes (MIDI).

## Wires out

- [Audio](../wires/audio.md): Sound.

## Connect next

- [FM Synth](fm-synth.md)
- [Strings & Pad](strings-pad.md)
- [Bass](bass.md)
