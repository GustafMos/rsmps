# Noise Gate

_Audio Effects_

Silences quiet parts, like hiss between words or notes.

## How to use

1. Wire a sound into Audio.
2. Change Opens above, Closed gain and Attack ms in the panel until it sounds right. Closed gain: How far the signal is reduced while the gate is closed.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Needs to be wired

- **Audio** _(needed)_: Wire a sound here.

## Settings

- **Opens above**: Starts at -45 dB. Goes from -90 to 0.
- **Closed gain**: How far the signal is reduced while the gate is closed. Starts at 60 dB. Goes from 0 to 90.
- **Attack ms**: Starts at 2. Goes from 0.1 to 100.
- **Hold ms**: Starts at 40. Goes from 0 to 500.
- **Release ms**: Starts at 120. Goes from 5 to 2000.

## Wires in

- [Audio](../wires/audio.md) _(needed)_: Sound.

## Wires out

- [Audio](../wires/audio.md): Sound.
