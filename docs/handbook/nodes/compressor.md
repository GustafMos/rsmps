# Compressor

_Audio Effects_

Evens out loud and quiet parts. Anything over the threshold is turned down by the ratio.

## How to use

1. Wire a sound into Audio.
2. You can also wire a sound into Sidechain (optional).
3. Change Threshold, Ratio and Attack ms in the panel until it sounds right.
4. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Needs to be wired

- **Audio** _(needed)_: Wire a sound here.

## Settings

- **Threshold**: Starts at -18 dB. Goes from -60 to 0.
- **Ratio**: Starts at 4. Goes from 1 to 20.
- **Attack ms**: Starts at 10. Goes from 0.1 to 200.
- **Release ms**: Starts at 120. Goes from 5 to 2000.
- **Knee**: Starts at 6 dB. Goes from 0 to 24.
- **Make-up gain**: Starts at 0 dB. Goes from 0 to 24.
- **Level detection**: Choices: Average RMS; Peak. Starts as Average RMS.
- **Mix**: Parallel compression: how much dry signal is blended back in. Starts at 1. Goes from 0 to 1.

## Wires in

- [Audio](../wires/audio.md) _(needed)_: Sound.
- [Sidechain](../wires/audio.md) _(optional)_: Sound.

## Wires out

- [Audio](../wires/audio.md): Sound.

## Connect next

- [Volume & Pan](gain.md)
