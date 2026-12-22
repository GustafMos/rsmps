# Displace 3D

_Generate_

Roughens the surface of a 3D shape with bumps.

## How to use

1. Wire a Solid into this node: the Solid output of a 3D Object or 3D Boolean.
2. Raise Amount to make the bumps taller. Change Bump size: small numbers give big slow bumps, large numbers give fine ones.
3. Set Animate to make the bumps move. It loops exactly.
4. The result is drawn right here. Wire its Solid output on into more 3D tools or a 3D Boolean.

## Needs to be wired

- **Solid** _(needed)_: Wire a Solid here: the Solid output of a 3D Object or 3D Boolean.

## In more detail

Makes the surface of a 3D shape bumpy, like rock or a lumpy potato. Wire the Solid of a 3D Object or 3D Boolean into it.

## Settings

- **Amount**: How far the surface moves in and out. Starts at 0.1. Goes from -1 to 1.
- **Bump size**: Bumps per unit: higher = smaller, finer bumps. Starts at 2. Goes from 0.1 to 20.
- **Animate**: Times the bumps come back to where they started, per loop (whole) or per second. 0 = still. Starts at 0 cycles per loop, or per second (the unit button). Goes from -8 to 8, whole numbers only.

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
