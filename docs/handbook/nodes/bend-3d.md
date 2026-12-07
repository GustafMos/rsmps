# Bend 3D

_Generate_

Bends a 3D shape along an axis.

## How to use

1. Wire a Solid into this node: the Solid output of a 3D Object or 3D Boolean.
2. Raise or lower Bend to curve it more or less. Negative bends the other way.
3. Pick the Axis it bends along (Y is up).
4. The result is drawn right here. Wire its Solid output on into more 3D tools or a 3D Boolean.

## Needs to be wired

- **Solid** _(needed)_: Wire a Solid here: the Solid output of a 3D Object or 3D Boolean.

## In more detail

Bends a 3D shape along an axis, like a banana. Wire the Solid of a 3D Object or 3D Boolean into it.

## Settings

- **Bend**: Degrees of bend for every unit along the axis. Starts at 30 degrees. Goes from -360 to 360.
- **Axis**: The line it bends along. Choices: X; Y; Z. Starts as Y.

## Wires in

- [Solid](../wires/sdf.md) _(needed)_: A solid 3D shape made from math (it can be combined and carved).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Material](../wires/material.md) _(optional)_: What the surface of a 3D object looks like (color, shine, texture).
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Solid](../wires/sdf.md): A solid 3D shape made from math (it can be combined and carved).
- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [3D Object](object-3d.md)
- [3D Boolean](boolean-3d.md)
