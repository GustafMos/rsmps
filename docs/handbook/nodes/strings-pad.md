# Strings & Pad

_Synth & MIDI_

Lush, slowly swelling pads and string-machine ensembles from thick detuned sawtooth layers with chorus.

## How to use

1. It already works on its own. To feed it, wire notes into MIDI.
2. Change Sound, Layers per note and Detune in the panel until it sounds right. Detune: In cents.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Settings

- **Sound**: Choices: Custom; Warm pad; String machine; Choir-ish. Starts as Warm pad.
- **Layers per note**: Starts at 7. Goes from 1 to 7, whole numbers only.
- **Detune**: In cents. Starts at 18. Goes from 0 to 50.
- **Swell in**: Starts at 0.9 seconds. Goes from 0.005 to 8.
- **Fade out**: Starts at 1.4 seconds. Goes from 0.01 to 10.
- **Brightness**: Starts at 1600 Hz. Goes from 100 to 16000.
- **Resonance**: Starts at 0.8. Goes from 0.3 to 4.
- **Ensemble chorus**: Starts at 0.5. Goes from 0 to 1.
- **Voice vowel amount**: Starts at 0. Goes from 0 to 1.
- **Vowel**: Choices: Ah; Oh; Ee; Oo. Starts as Ah.
- **Notes at once**: Starts at 6. Goes from 1 to 8, whole numbers only.
- **Volume**: Starts at -12 dB. Goes from -60 to 6.

## Wires in

- [MIDI](../wires/midi.md) _(optional)_: Musical notes (MIDI).

## Wires out

- [Audio](../wires/audio.md): Sound.

## Connect next

- [Synth](synth.md)
- [FM Synth](fm-synth.md)
- [MIDI Device](midi-device.md)
