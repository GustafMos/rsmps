# Pitch Correction

_Audio Effects_

Tunes a voice or a single instrument to the nearest note of a scale, from gentle correction to the hard robotic effect. Keeps the character of the voice.

## How to use

1. Wire a sound into Audio.
2. Change Scale, Key and Retune speed in the panel until it sounds right. Scale: The notes the voice is moved onto. All notes = the nearest semitone.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Needs to be wired

- **Audio** _(needed)_: Wire a sound here.

## Settings

- **Scale**: The notes the voice is moved onto. All notes = the nearest semitone. Choices: All notes; Major; Minor; Pentatonic major; Pentatonic minor; Blues; Dorian; Harmonic minor. Starts as All notes.
- **Key**: Choices: C; C#; D; D#; E; F; F#; G; G#; A; A#; B. Starts as C.
- **Retune speed**: How quickly a note is pulled in tune, in milliseconds. 0 snaps at once: the hard, robotic effect. 50 to 150 sounds natural and keeps vibrato. Starts at 60. Goes from 0 to 500.
- **Amount**: How much of the correction is applied. 0 leaves the pitch as sung. Starts at 1. Goes from 0 to 1.
- **Shift**: Move the whole voice up or down in semitones after tuning. The voice keeps its character (no chipmunk). Starts at 0 semitones. Goes from -12 to 12, whole numbers only.
- **Gate level**: Sound quieter than this is not tuned. Starts at -50 dB. Goes from -80 to -10.
- **Low latency**: For singing live with headphones: the sound comes back about 30 ms sooner (45 instead of 75 ms). Tuning of fast notes and vibrato is a little looser. A switch, off to start with.
- **Mix**: Below 1 the untuned voice is heard too: a doubling effect. Starts at 1. Goes from 0 to 1.

## Wires in

- [Audio](../wires/audio.md) _(needed)_: Sound.

## Wires out

- [Audio](../wires/audio.md): Sound.

## Connect next

- [Pitch Shift](pitch-shift.md)
