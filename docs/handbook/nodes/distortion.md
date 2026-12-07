# Distortion

_Audio Effects_

Adds grit: soft or hard clipping, wave folding, or lo-fi bit crushing.

## How to use

1. Wire a sound into Audio.
2. Change Style, Drive and Bits in the panel until it sounds right.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Needs to be wired

- **Audio** _(needed)_: Wire a sound here.

## Settings

- **Style**: Choices: Soft clip; Hard clip; Wave fold; Bit crush. Starts as Soft clip.
- **Drive**: Starts at 12 dB. Goes from 0 to 48.
- **Bits**: Starts at 8. Goes from 1 to 16, whole numbers only.
- **Sample-rate divide**: Starts at 1. Goes from 1 to 32, whole numbers only.
- **Tone**: Dark to bright. Starts at 1. Goes from 0 to 1.
- **Output level**: Starts at -6 dB. Goes from -36 to 12.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Audio](../wires/audio.md) _(needed)_: Sound.

## Wires out

- [Audio](../wires/audio.md): Sound.

## Connect next

- [Limiter](limiter.md)
