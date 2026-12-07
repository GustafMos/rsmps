# Bass

_Synth & MIDI_

A mono bass synth: acid squelch, deep sub, or a growling reese. Overlap notes to slide between them.

## How to use

1. It already works on its own. To feed it, wire notes into MIDI.
2. Change Sound, Saw and Square in the panel until it sounds right.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Settings

- **Sound**: Choices: Custom; Acid; Sub; Reese. Starts as Acid.
- **Saw**: Starts at 1. Goes from 0 to 1.
- **Square**: Starts at 0. Goes from 0 to 1.
- **Sub level**: One octave down. Starts at 0. Goes from 0 to 1.
- **Saw 2 detune** _(advanced)_: In cents. Starts at 0. Goes from 0 to 60.
- **Cutoff**: Starts at 420 Hz. Goes from 30 to 8000.
- **Resonance**: Starts at 0.82. Goes from 0 to 1.
- **Env octaves**: Envelope amount, in octaves. Starts at 3.2. Goes from 0 to 6.
- **Envelope decay**: Starts at 0.22 seconds. Goes from 0.02 to 2.
- **Accent**: Hard notes get louder and snappier. Starts at 0.7. Goes from 0 to 1.
- **Slide ms**: Starts at 55. Goes from 0 to 500.
- **Drive**: Starts at 0.35. Goes from 0 to 1.
- **Attack ms** _(advanced)_: Starts at 1. Goes from 0.5 to 500.
- **Release ms** _(advanced)_: Starts at 60. Goes from 5 to 3000.
- **Volume**: Starts at -8 dB. Goes from -60 to 6.

## Wires in

- [MIDI](../wires/midi.md) _(optional)_: Musical notes (MIDI).

## Wires out

- [Audio](../wires/audio.md): Sound.

## Connect next

- [FM Synth](fm-synth.md)
- [Synth](synth.md)
