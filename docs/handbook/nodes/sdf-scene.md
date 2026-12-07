# SDF Scene

_SDF Modelling_

A place to model with SDF shapes. It starts with one sphere; double-click it to open it and add more shapes, combine them smoothly, mirror or repeat them.

## How to use

1. It already works on its own. To feed it, wire a camera into Camera.
2. Its outputs are Image, Depth and Scene: wire the ones you need into the nodes that use them.

## In more detail

A place to model with SDF shapes. It starts with one sphere; double-click it to open it and add more shapes, combine them smoothly, mirror or repeat them. It draws the result, and can also be wired into another SDF Scene.

## Settings

This node has no settings. Wire it up and it does its job.

## Wires in

- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Material](../wires/material.md) _(optional)_: What the surface of a 3D object looks like (color, shine, texture).
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Depth](../wires/image.md): A picture (one frame of a picture or video).
- [Scene](../wires/sdf.md): A solid 3D shape made from math (it can be combined and carved).

## Connect next

- [SDF Shape](sdf-shape.md)
- [SDF Modify](sdf-modify.md)
- [Scene Output](sdf-render.md)
