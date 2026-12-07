# SDF Combine

_SDF Modelling_

Joins 3D shapes into one: add them together, cut one out of another, or keep only where they overlap.

## How to use

1. Wire two or more shapes into Shapes. The first one is the base.
2. Choose Union, Subtract or Intersect, and raise Smoothness to round the join.
3. Wire Combined into the next node, for example another Combine or a Transform.

## Needs to be wired

- **Shapes** _(needed)_: The shapes to join: at least two.

## In more detail

Joins shapes: Union adds them, Subtract cuts every later shape out of the first one, Intersect keeps only the overlap. Smoothness rounds the join and blends the colors.

## Settings

- **Operation**: Subtract cuts shapes 2 and up out of shape 1 (the base). Union and Intersect ignore the order. Choices: Union; Subtract; Intersect. Starts as Union.
- **Smoothness**: Blend radius of the join. 0 = hard edge. Colors blend too. Starts at 0. Goes from 0 to 3.

## Wires in

- [Shapes](../wires/sdf.md) _(optional)_: A solid 3D shape made from math (it can be combined and carved). Takes several wires.

## Wires out

- [Combined](../wires/sdf.md): A solid 3D shape made from math (it can be combined and carved).

## Connect next

- [SDF Scene](sdf-scene.md)
