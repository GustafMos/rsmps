# Viewport Camera

_Generate_

The viewer's Orbit view: the view you are looking around with. Only ever inside the viewer, never in your project.

## How to use

1. It already works on its own. To feed it, wire a camera into Camera.
2. Use the Camera output: wire it into a node that takes a camera.

## Settings

- **View**: Set it in the panel and watch what changes.

## Wires in

- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Camera](../wires/camera.md): A 3D camera: the point of view, field of view and what it carries with it.

## Connect next

- [3D Camera](camera.md)
- [Camera Cut](camera-cut.md)
- [Projector Camera](projector-camera.md)
