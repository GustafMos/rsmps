# Notes to Points

_Points_

Makes one point for every note being held. The point sits across by pitch and up by how hard the key was pressed, and carries Pitch, Velocity and Held.

## How to use

1. Wire notes (a MIDI Keyboard, a MIDI Device or an Audio Timeline) into Notes. Nothing shows until a key is down.
2. Select the MIDI Keyboard and press keys: a point appears for each and disappears when you let go.
3. Wire Points into Draw Points to see them, or into Copy to Points to grow a shape on every key.

## Needs to be wired

- **Notes** _(needed)_: Wire the notes into Notes: a MIDI Keyboard, a MIDI Device or an Audio Timeline.

## In more detail

Makes one point for every key you hold down: across by pitch, up by how hard you pressed. Pressing keys makes points appear.

## Settings

- **Lowest note**: The note that sits at the left edge. Starts at 48. Goes from 0 to 126, whole numbers only.
- **Highest note**: The note that sits at the right edge. Starts at 84. Goes from 1 to 127, whole numbers only.
- **Size**: How big the spread is in the scene. 2 is as wide as a picture turned into points. Starts at 2. Goes from 0.1 to 20.

## Wires in

- [Notes](../wires/midi.md) _(optional)_: Musical notes (MIDI).

## Wires out

- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Picture](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [MIDI to Numbers](midi-value.md)
- [MIDI Keyboard](midi-keyboard.md)
- [Draw Points](draw-points.md)
- [Copy to Points](copies-on-points.md)
