# Envelope Follower

_Math & Utility_

Listens to a sound (for example the microphone) and turns its loudness, bass/mid/treble and pitch into numbers that can move anything.

## How to use

1. It already works on its own. To feed it, wire a sound into Sound.
2. Change Input boost, Rise ms and Fall ms in the panel until it does what you want.
3. Its outputs are Loudness, Peak, Bass, Mids, Treble and Pitch: wire the ones you need into the nodes that use them.

## Settings

- **Input boost**: Starts at 0 dB. Goes from -24 to 48.
- **Rise ms**: Starts at 10. Goes from 1 to 1000.
- **Fall ms**: Starts at 150. Goes from 1 to 3000.
- **Quietest**: Sounds at or below this loudness give the From value. Also the noise floor for pitch. Starts at -60 dB. Goes from -100 to -10.
- **Loudest**: The level that gives To. Starts at -6 dB. Goes from -40 to 6.
- **From**: Starts at 0. At least -1000000.
- **To**: Starts at 1. At least -1000000.
- **Lowest note**: Starts at 36. Goes from 24 to 100, whole numbers only.
- **Highest note**: Starts at 84. Goes from 40 to 108, whole numbers only.
- **Pitch sensitivity**: Starts at 0.5. Goes from 0 to 1.
- **Hold pitch**: Keep the last pitch while silent. A switch, on to start with.
- **Pitch smooth ms**: Starts at 40. Goes from 0 to 1000.

## Wires in

- [Sound](../wires/audio.md) _(optional)_: Sound.

## Wires out

- [Loudness](../wires/number.md): A single number.
- [Peak](../wires/number.md): A single number.
- [Bass](../wires/number.md): A single number.
- [Mids](../wires/number.md): A single number.
- [Treble](../wires/number.md): A single number.
- [Pitch](../wires/number.md): A single number.

## Connect next

- [MIDI to Numbers](midi-value.md)
- [Beat Detector](beat-detect.md)
- [MIDI Trigger](midi-trigger.md)

## See it working

These templates use it. Open one and press play.

- **Pulse to the beat** (template): A circle that swells with the loudness of your clip. Drop a clip with sound on the Media In node.
