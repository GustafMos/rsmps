# Audio Filter

_Audio Effects_

Removes highs (low-pass), lows (high-pass), everything but a band, or one band (notch). Can sweep automatically.

## How to use

1. Wire a sound into Audio.
2. Change Type, Cutoff and Resonance in the panel until it sounds right. Resonance: The filter Q.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Needs to be wired

- **Audio** _(needed)_: Wire a sound here.

## Settings

- **Type**: Choices: Low-pass; High-pass; Band-pass; Notch. Starts as Low-pass.
- **Cutoff**: Starts at 1000 Hz. Goes from 20 to 20000.
- **Resonance**: The filter Q. Starts at 0.707. Goes from 0.1 to 20.
- **Mod depth**: Starts at 0. Goes from 0 to 4.
- **Mod rate**: Starts at 1 cycles per loop, or per second (the unit button). Goes from 0 to 64, whole numbers only.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Audio](../wires/audio.md) _(needed)_: Sound.

## Wires out

- [Audio](../wires/audio.md): Sound.

## Connect next

- [Delay](delay.md)
- [Flanger](flanger.md)
- [Tremolo](tremolo.md)
