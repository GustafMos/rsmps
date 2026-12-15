# Beat Detect

_Math & Utility_

Finds the beat of a sound and gives you numbers that pulse on every hit, ramp through every beat and count the beats, so cuts and effects land on the music.

## How to use

1. It already works on its own. To feed it, wire a sound into Sound.
2. Choose your file in Sound file. Change Source, Sensitivity and Min gap ms in the panel until it does what you want. Source: Auto uses the analyzed file when there is one, and listens live otherwise.
3. Its outputs are Hit, Beat pulse, Beat ramp, Bar ramp, Tempo, Kick, Snare, Hat, Loudness and Beat count: wire the ones you need into the nodes that use them.

## Settings

- **Source**: Auto uses the analyzed file when there is one, and listens live otherwise. Choices: Analyzed if any; Always live. Starts as Analyzed if any.
- **Sound file**: The file to analyze. Wire the same sound into the Sound input. Your own files: drop them on the node or choose them here.
- **Sensitivity**: Higher finds softer hits (and a few false ones). Starts at 0.5. Goes from 0 to 1.
- **Min gap ms**: Hits closer than this count as one. Starts at 70. Goes from 20 to 400.
- **Pulse ms**: How long a pulse takes to fade out after a hit. Starts at 150. Goes from 10 to 2000.
- **Beats per bar**: Starts at 4. Goes from 1 to 16, whole numbers only.
- **Quietest**: Starts at -50 dB. Goes from -100 to -10.
- **Loudest**: Starts at -6 dB. Goes from -40 to 6.
- **Offset ms**: Shift every hit and beat. Negative = earlier (analyzed file and live grid), positive = later. Starts at 0. Goes from -500 to 500.
- **Fixed tempo**: 0 = the analyzed beats. Otherwise a steady grid at this tempo, lined up on the first analyzed beat. Analyzed file only. Starts at 0. Goes from 0 to 300.
- **Double time**: Twice as many beats. Analyzed file only. A switch, off to start with.
- **Half time**: Every second beat. Analyzed file only. A switch, off to start with.
- **Snap to loop**: With Loop on: make the beats divide the loop evenly when the tempo nearly fits. Analyzed file only. A switch, off to start with.
- **Analysis**: Set it in the panel and watch what changes.

## Wires in

- [Sound](../wires/audio.md) _(optional)_: Sound.

## Wires out

- [Hit](../wires/number.md): A single number.
- [Beat pulse](../wires/number.md): A single number.
- [Beat ramp](../wires/number.md): A single number.
- [Bar ramp](../wires/number.md): A single number.
- [Tempo](../wires/number.md): A single number.
- [Kick](../wires/number.md): A single number.
- [Snare](../wires/number.md): A single number.
- [Hat](../wires/number.md): A single number.
- [Loudness](../wires/number.md): A single number.
- [Beat count](../wires/number.md): A single number.

## Connect next

- [Note Pulse](midi-trigger.md)
- [Envelope Follower](audio-level.md)
- [Animate](animate.md)
