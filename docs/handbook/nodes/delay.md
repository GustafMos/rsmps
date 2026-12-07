# Audio Echo

_Audio Effects_

Audio echo: repeats the sound after a short time, fading away. Can bounce between left and right.

## How to use

1. Wire a sound into Audio.
2. Change Time from tempo, Time ms and Tempo BPM in the panel until it sounds right.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Needs to be wired

- **Audio** _(needed)_: Wire a sound here.

## Settings

- **Time from tempo**: Choices: Milliseconds; Half note; Quarter note; Dotted eighth; Eighth note; Sixteenth note. Starts as Milliseconds.
- **Time ms**: Starts at 350. Goes from 1 to 2000.
- **Tempo BPM**: Starts at 120. Goes from 40 to 240.
- **Repeats**: Starts at 0.4. Goes from 0 to 0.95.
- **Darken repeats**: Starts at 0.3. Goes from 0 to 1.
- **Ping-pong**: A switch, off to start with.
- **Mix**: Starts at 0.35. Goes from 0 to 1.

## Wires in

- [Audio](../wires/audio.md) _(needed)_: Sound.

## Wires out

- [Audio](../wires/audio.md): Sound.

## Connect next

- [Audio Filter](filter.md)
