# Flanger

_Audio Effects_

A sweeping, whooshing comb effect, like a jet passing overhead.

## How to use

1. Wire a sound into Audio.
2. Change Rate, Depth and Delay in the panel until it sounds right.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Needs to be wired

- **Audio** _(needed)_: Wire a sound here.

## Settings

- **Rate**: Starts at 0.3 Hz. Goes from 0.02 to 5.
- **Depth**: Starts at 0.7. Goes from 0 to 1.
- **Delay**: The centre delay time, in milliseconds. Starts at 2. Goes from 0.2 to 8.
- **Feedback**: Starts at 0.5. Goes from -0.95 to 0.95.
- **Mix**: Starts at 0.5. Goes from 0 to 1.

## Wires in

- [Audio](../wires/audio.md) _(needed)_: Sound.

## Wires out

- [Audio](../wires/audio.md): Sound.

## Connect next

- [Chorus](chorus.md)
- [Audio Filter](filter.md)
