# Repeat 3D

_Generate_

Copies a 3D shape in a row, a grid or a block.

## How to use

1. Wire a Solid into this node: the Solid output of a 3D Object or 3D Boolean.
2. Set how many Copies you want along X, Y and Z. 1 means no extra copies that way.
3. Set the Spacing between copies. Keep it larger than the shape so copies do not overlap.
4. The result is drawn right here. Wire its Solid output on into more 3D tools or a 3D Boolean.

## Needs to be wired

- **Solid** _(needed)_: Wire a Solid here: the Solid output of a 3D Object or 3D Boolean.

## In more detail

Makes copies of a 3D shape in a row, a flat grid or a block. Wire the Solid of a 3D Object or 3D Boolean into it.

## Settings

- **Copies X**: How many copies left to right, centred on the middle. 1 = none. Starts at 3. Goes from 1 to 32, whole numbers only.
- **Copies Y**: Up and down. Starts at 1. Goes from 1 to 32, whole numbers only.
- **Copies Z**: Front to back. Starts at 1. Goes from 1 to 32, whole numbers only.
- **Spacing X**: Distance between copies. Starts at 1.5. Goes from 0.05 to 20.
- **Spacing Y**: Starts at 1.5. Goes from 0.05 to 20.
- **Spacing Z**: Starts at 1.5. Goes from 0.05 to 20.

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
