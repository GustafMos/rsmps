# Tone Generator

_Audio Source_

A steady tone (sine, triangle, saw, square) or white noise. Handy for testing effects.

## How to use

1. Add it. It needs no wires: it makes a sound by itself.
2. Change Wave, Pitch and Level in the panel until it sounds right.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Settings

- **Wave**: Choices: Sine; Triangle; Saw; Square; White noise. Starts as Sine.
- **Pitch**: Starts at 440 Hz. Goes from 20 to 20000.
- **Level**: Starts at -12 dB. Goes from -60 to 0.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Audio](../wires/audio.md): Sound.

## See it working

These templates use it. Open one and press play.

- **Scope Waterfall** (template): A glowing sound line with its past stacked behind it, like a ridge-line album cover. Swap the Tone Generator for your sound.
- **Spiral that wobbles with the music** (template): A picture spiraling in and in, with the edge of every copy moving like the sound. Swap the Tone Generator for your sound and the colored cells for your picture.
