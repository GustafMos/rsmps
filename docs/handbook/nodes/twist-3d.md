# Twist 3D

_Generate_

Twists a 3D shape more and more along an axis.

## How to use

1. Wire a Solid into this node: the Solid output of a 3D Object or 3D Boolean.
2. Raise or lower Twist to turn it more or less. Negative twists the other way.
3. Pick the Axis it twists around (Y is up).
4. The result is drawn right here. Wire its Solid output on into more 3D tools or a 3D Boolean.

## Needs to be wired

- **Solid** _(needed)_: Wire a Solid here: the Solid output of a 3D Object or 3D Boolean.

## In more detail

Twists a 3D shape around an axis, like wringing a cloth. Wire the Solid of a 3D Object or 3D Boolean into it.

## Settings

- **Twist**: Degrees of turn for every unit along the axis. Starts at 45 degrees. Goes from -360 to 360.
- **Axis**: The line it twists around. Choices: X; Y; Z. Starts as Y.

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
