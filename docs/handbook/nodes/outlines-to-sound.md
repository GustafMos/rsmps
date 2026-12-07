# Outlines to Sound

_Audio Source_

Turns the outlines of any picture (a 3D Object, a Shape, Text, a video) into a sound. On an oscilloscope set to XY, that sound draws the outlines.

## How to use

1. Wire a picture into Picture. Wire a 3D Object's Depth into Depth as well to draw its inner edges too.
2. Wire Sound into an Audio Out to hear it, and into an Oscilloscope to see it drawn.
3. Lower Draw speed for more detail (it flickers more). Raise it for a steadier, higher sound.
4. Moving pictures move on the scope. The easy way to set all this up: select a 3D Object, Shape or Text and press Draw on oscilloscope.

## Needs to be wired

- **Picture** _(needed)_: Wire a picture in. Any node that makes a picture will do.

## In more detail

Turns the outlines of a picture into a sound that draws them on an oscilloscope. Left sound = across, right sound = up and down.

## Settings

- **Draw speed**: How many times a second the whole drawing is drawn. Lower: more detail but more flicker. It is also the pitch you hear. Starts at 50. Goes from 20 to 200.
- **Detail**: How many small lines to keep. More detail takes longer to draw, so it flickers more. Starts at 0.5. Goes from 0 to 1.
- **Edge sensitivity**: How faint a change in color still counts as an edge. Higher finds more edges. Starts at 0.5. Goes from 0 to 1.
- **Size**: How big the drawing is on the scope, and how loud the sound is. Starts at 0.8. Goes from 0 to 1.
- **Inner edges**: Shows the Depth socket. Wire a 3D Object's Depth there to draw its inner edges, not just its outline. A switch, off to start with.

## Wires in

- [Picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Depth](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Sound](../wires/audio.md): Sound.

## Connect next

- [Oscilloscope](oscilloscope.md)
- [Audio Output](audio-out.md)
- [3D Object](object-3d.md)

## See it working

These templates use it. Open one and press play.

- **Draw a spinning cube on an oscilloscope** (template): A cube turns its outlines into a sound that an oscilloscope draws. Press Play and turn the sound up. Swap the cube for any picture.
