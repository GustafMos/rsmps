# Reverb

_Audio Effects_

Makes the sound seem to be in a room or hall.

## How to use

1. Wire a sound into Audio.
2. Change Room size, Decay time and Damping in the panel until it sounds right. Damping: Higher = darker tail.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Needs to be wired

- **Audio** _(needed)_: Wire a sound here.

## Settings

- **Room size**: Starts at 0.6. Goes from 0 to 1.
- **Decay time**: Starts at 2.5 seconds. Goes from 0.1 to 20.
- **Damping**: Higher = darker tail. Starts at 0.4. Goes from 0 to 1.
- **Pre-delay ms**: Starts at 15. Goes from 0 to 250.
- **Stereo width**: Starts at 1. Goes from 0 to 1.
- **Mix**: Starts at 0.3. Goes from 0 to 1.

## Wires in

- [Audio](../wires/audio.md) _(needed)_: Sound.

## Wires out

- [Audio](../wires/audio.md): Sound.
