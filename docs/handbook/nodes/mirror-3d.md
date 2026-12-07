# Mirror 3D

_Generate_

Mirrors a 3D shape across the middle, so the two sides match.

## How to use

1. Wire a Solid into this node: the Solid output of a 3D Object or 3D Boolean.
2. Tick the directions to mirror: X is left and right, Y is up and down, Z is front and back.
3. Move the shape away from the middle first to see the copy appear on the other side.
4. The result is drawn right here. Wire its Solid output on into more 3D tools or a 3D Boolean.

## Needs to be wired

- **Solid** _(needed)_: Wire a Solid here: the Solid output of a 3D Object or 3D Boolean.

## In more detail

Makes a 3D shape the same on both sides by mirroring it across the middle. Wire the Solid of a 3D Object or 3D Boolean into it.

## Settings

- **Mirror X**: Copy across the line x = 0 (left and right). A switch, on to start with.
- **Mirror Y**: Up and down. A switch, off to start with.
- **Mirror Z**: Front and back. A switch, off to start with.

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
