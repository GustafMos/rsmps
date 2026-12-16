# Light Wrap

_Composite_

Puts a see-through picture (a 3D render, a cutout) over a background and bleeds the background's light onto its edges, so it sits in the shot instead of looking stuck on.

## How to use

1. Wire the picture you want to place into Foreground (for example a 3D Scene).
2. Wire your footage or backdrop into Background.
3. Raise Width for a wider glow of background light at the edges, and Strength for a brighter one.
4. Use the Image output: it is the finished picture, background included.

## Needs to be wired

- **Foreground** _(needed)_: Wire the picture to place (it needs see-through parts), such as a 3D Scene.
- **Background** _(needed)_: Wire the footage or backdrop it goes over.

## In more detail

Lays a picture with see-through parts (like a 3D render) over a background and lets the background light spill onto its edges, so it looks like it is in the same place.

## Settings

- **Width**: How far in from the edge the background light reaches. Starts at 24 pixels. Goes from 1 to 200.
- **Strength**: How bright the wrapped light is. 0 = plain placement. Starts at 0.7. Goes from 0 to 2.

## Wires in

- [Foreground](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Background](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Merge](merge.md)
- [3D Scene](scene-3d.md)
- [Camera Tracker](track-camera.md)

## See it working

These templates use it. Open one and press play.

- **Explosion in your footage** (template): Drop in a clip you filmed while moving, press Track on Camera Tracker, and an explosion goes off on the floor of your shot, lighting it and throwing shadows.
