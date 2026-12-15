# Pitch Shift

_Audio Effects_

Moves the pitch up or down by a number of semitones without changing the speed.

## How to use

1. Wire a sound into Audio.
2. Change Shift, Grain size and Mix in the panel until it sounds right.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Needs to be wired

- **Audio** _(needed)_: Wire a sound here.

## Settings

- **Shift**: Starts at 7 semitones. Goes from -24 to 24.
- **Grain size**: Length of each small piece of sound that is moved, in milliseconds. Starts at 60. Goes from 20 to 150.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Audio](../wires/audio.md) _(needed)_: Sound.

## Wires out

- [Audio](../wires/audio.md): Sound.

## Connect next

- [Chorus](chorus.md)
- [Pitch Correction](pitch-correct.md)
