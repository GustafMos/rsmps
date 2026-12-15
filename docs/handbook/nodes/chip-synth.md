# Chip Synth

_Synth & MIDI_

Retro game-console sounds: square waves with different widths, a stepped triangle, noise, fast arpeggios and 16-step volume. The sound of pixel art.

## How to use

1. It already works on its own. To feed it, wire notes into MIDI.
2. Change Sound, Wave and Pulse width sweep in the panel until it sounds right. Pulse width sweep: Sweeps the pulse width between 12.5% and 50%. 0 = fixed.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Settings

- **Sound**: Choices: Custom; Chip lead; Pulse chirp; Retro arpeggio; Triangle bass; Noise hi-hat; Noise snare. Starts as Chip lead.
- **Wave**: Choices: Pulse 12.5%; Pulse 25%; Pulse 50%; Pulse 75%; Triangle; Noise long; Noise short. Starts as Pulse 25%.
- **Pulse width sweep**: Sweeps the pulse width between 12.5% and 50%. 0 = fixed. Starts at 0 Hz. Goes from 0 to 10.
- **Arpeggio**: Choices: Off; octave; major; minor; major7; minor7; power; major-up. Starts as Off.
- **Arpeggio speed**: Starts at 30 Hz. Goes from 4 to 100.
- **Vibrato cents**: Starts at 0. Goes from 0 to 100.
- **Vibrato speed** _(advanced)_: Starts at 5.5 Hz. Goes from 0.5 to 12.
- **Vibrato delay** _(advanced)_: Starts at 0 seconds. Goes from 0 to 2.
- **Start slide** _(advanced)_: Each note starts this many semitones away and slides to its pitch. Starts at 0 semitones. Goes from -24 to 24.
- **Slide time** _(advanced)_: Starts at 0.1 seconds. Goes from 0.005 to 1.
- **Fade in ms**: Starts at 0. Goes from 0 to 500.
- **Fade down s**: 0 = none. Starts at 0.3 seconds. Goes from 0 to 3.
- **Hold level**: 0 to 15. Starts at 12. Goes from 0 to 15, whole numbers only.
- **Fade out**: Starts at 0.06 seconds. Goes from 0.001 to 3.
- **16-step volume** _(advanced)_: A switch, on to start with.
- **Grit** _(advanced)_: DPCM-style crush. Choices: Off; 4-bit; 3-bit; 2-bit. Starts as Off.
- **Transpose**: Starts at 0 semitones. Goes from -36 to 36, whole numbers only.
- **Notes at once** _(advanced)_: Starts at 4. Goes from 1 to 8, whole numbers only.
- **Volume**: Starts at -9 dB. Goes from -60 to 6.

## Wires in

- [MIDI](../wires/midi.md) _(optional)_: Musical notes (MIDI).

## Wires out

- [Audio](../wires/audio.md): Sound.

## Connect next

- [Drum Synth](drum.md)
- [FM Synth](fm-synth.md)
- [Pluck Synth](pluck.md)
- [Synth](synth.md)
