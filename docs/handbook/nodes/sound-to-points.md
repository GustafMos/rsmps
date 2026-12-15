# Sound to Points

_Points_

Turns the sound you wire in into a row of points that dance to it. Every point carries its Level and Band, so other nodes can use them.

## How to use

1. Wire a sound (a Synth, a clip or the microphone) into Sound. Points appear at once.
2. Pick a Shape: a wave line, a ring, a left/right drawing or pitch bars. Raise Points for a smoother line.
3. Wire Points into Draw Points to see them, or into Copy to Points or Point Trails to make something with them.

## Needs to be wired

- **Sound** _(needed)_: Wire the sound you want to see into Sound.

## In more detail

Turns a sound into points that move with it: a wave line, a ring, a left/right drawing or pitch bars. Wire the points into anything that takes points.

## Settings

- **Shape**: Wave line: time across, level up and down. Circle: the wave wrapped round a ring. Left/right drawing: left sound across, right sound up (a mono sound is a diagonal line). Spectrum: low pitches left, high right. Choices: Wave line; Circle; Left/right drawing; Spectrum. Starts as Wave line.
- **Points**: How many points the sound is cut into. Starts at 64. Goes from 8 to 128, whole numbers only.
- **Size**: How big the shape is in the scene. 2 is as wide as a picture turned into points. Starts at 2. Goes from 0.1 to 20.
- **Input boost** _(advanced)_: Raise it if the shape is small. Starts at 6 dB. Goes from -24 to 48.
- **Time shown ms** _(advanced)_: How much sound fits in one shape. Short: single waves. Long: the outline of the sound. Starts at 25. Goes from 2 to 250.
- **Steady** _(advanced)_: Starts the shape where the wave crosses zero going up, so a held note stands still. A switch, on to start with.

## Wires in

- [Sound](../wires/audio.md) _(optional)_: Sound.

## Wires out

- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Picture](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Oscilloscope](oscilloscope.md)
- [Draw Points](draw-points.md)
- [Copy to Points](copies-on-points.md)
- [Points to Sound](points-to-sound.md)
