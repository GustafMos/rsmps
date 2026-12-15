# Points to Sound

_Audio Source_

Plays your points as a sound. On an oscilloscope set to XY, the sound draws the points, one after another in their order.

## How to use

1. Wire points into Points. A circle of points or a path works best (Join Nearby Points can order loose points into a line).
2. Wire Sound into an Audio Out to hear it, and into an Oscilloscope set to Stereo XY to see it drawn.
3. Pitch is how many times a second the drawing is traced: higher is a higher sound. Volume is how loud and how big.

## Needs to be wired

- **Points** _(needed)_: Wire points in: from To Points, Sound to Points, a path or a shape.

## In more detail

Plays points as a sound that draws them on an oscilloscope. Left sound = across, right sound = up and down, in the order of the points.

## Settings

- **Pitch**: How many times a second the whole drawing is traced. It is the pitch you hear. Many points trace with a rougher sound. Starts at 110 Hz. Goes from 20 to 1000.
- **Volume**: How loud the sound is, and how big the drawing is on the scope. Starts at 0.8. Goes from 0 to 1.
- **Fill the scope** _(advanced)_: On: the drawing is centred and scaled to fill the scope. Off: it keeps its size in the scene (see Scene reach). A switch, on to start with.
- **Scene reach** _(advanced)_: How far from the middle of the scene is the edge of the scope. 2 matches Sound to Points at its normal Size. Starts at 2. Goes from 0.1 to 100.

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Wires out

- [Sound](../wires/audio.md): Sound.

## Connect next

- [Outlines to Sound](outlines-to-sound.md)
- [Sound to Points](sound-to-points.md)
- [Oscilloscope](oscilloscope.md)
- [Audio Output](audio-out.md)
- [Join Nearby Points](join-nearby-points.md)
