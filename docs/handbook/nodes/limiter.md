# Limiter

_Audio Effects_

A brick wall: nothing gets louder than the ceiling. Push the input to make things louder safely.

## How to use

1. Wire a sound into Audio.
2. Change Input boost, Ceiling and Release ms in the panel until it sounds right.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Needs to be wired

- **Audio** _(needed)_: Wire a sound here.

## Settings

- **Input boost**: Starts at 0 dB. Goes from 0 to 24.
- **Ceiling**: Starts at -1 dB. Goes from -24 to 0.
- **Release ms**: Starts at 100. Goes from 10 to 1000.

## Wires in

- [Audio](../wires/audio.md) _(needed)_: Sound.

## Wires out

- [Audio](../wires/audio.md): Sound.

## Connect next

- [Distortion](distortion.md)
