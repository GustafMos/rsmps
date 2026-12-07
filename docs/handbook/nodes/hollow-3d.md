# Hollow 3D

_Generate_

Hollows a 3D shape out into a thin skin.

## How to use

1. Wire a Solid into this node: the Solid output of a 3D Object or 3D Boolean.
2. Set the Wall thickness: small is a thin eggshell, large is nearly solid.
3. Cut a piece out with a 3D Boolean afterwards to see inside.
4. The result is drawn right here. Wire its Solid output on into more 3D tools or a 3D Boolean.

## Needs to be wired

- **Solid** _(needed)_: Wire a Solid here: the Solid output of a 3D Object or 3D Boolean.

## In more detail

Hollows a 3D shape out into a thin skin, like an eggshell. Wire the Solid of a 3D Object or 3D Boolean into it.

## Settings

- **Wall thickness**: How thick the skin is. Starts at 0.08. Goes from 0.001 to 2.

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
- [Round 3D](round-3d.md)
