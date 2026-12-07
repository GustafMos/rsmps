# Tremolo

_Audio Effects_

Makes the volume pulse. With Stereo spread it swings the sound left and right (auto-pan).

## How to use

1. Wire a sound into Audio.
2. Change Speed, Depth and Shape in the panel until it sounds right.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Needs to be wired

- **Audio** _(needed)_: Wire a sound here.

## Settings

- **Speed**: Starts at 5 Hz. Goes from 0.05 to 30.
- **Depth**: Starts at 0.7. Goes from 0 to 1.
- **Shape**: Choices: Smooth; Triangle; Choppy. Starts as Smooth.
- **Stereo spread**: Auto-pan. Starts at 0. Goes from 0 to 1.

## Wires in

- [Audio](../wires/audio.md) _(needed)_: Sound.

## Wires out

- [Audio](../wires/audio.md): Sound.

## Connect next

- [Audio Filter](filter.md)
