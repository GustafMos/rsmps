# SDF Modify

_SDF Modelling_

Changes everything that comes in: Mirror it, Repeat it in a grid, Round its edges, make it a hollow Shell, Twist or Bend it, or roughen it with noise (Displace).

## How to use

1. Wire a 3D shape into Shapes.
2. Change Modifier, Mirror X and Mirror Y in the panel until it does what you want. Mirror X: Copy across the plane x = 0.
3. Use the Modified output: wire it into a node that takes a 3D shape.

## Needs to be wired

- **Shapes** _(needed)_: Wire a 3D shape here.

## Settings

- **Modifier**: Choices: Mirror; Repeat; Round; Shell; Twist; Bend; Displace by noise. Starts as Mirror.
- **Mirror X**: Copy across the plane x = 0. A switch, on to start with.
- **Mirror Y**: A switch, off to start with.
- **Mirror Z**: A switch, off to start with.
- **Copies X**: How many copies along x, centred on the middle. 1 = none. Starts at 3. Goes from 1 to 32, whole numbers only.
- **Copies Y**: Starts at 1. Goes from 1 to 32, whole numbers only.
- **Copies Z**: Starts at 1. Goes from 1 to 32, whole numbers only.
- **Spacing X**: Distance between copies. Keep it larger than the shape so copies do not overlap. Starts at 1.5. Goes from 0.05 to 20.
- **Spacing Y**: Starts at 1.5. Goes from 0.05 to 20.
- **Spacing Z**: Starts at 1.5. Goes from 0.05 to 20.
- **Rounding**: Grows the shapes by this much with soft edges. Starts at 0.1. Goes from 0 to 2.
- **Wall thickness**: Hollows the shapes into a skin this thick. Starts at 0.08. Goes from 0.001 to 2.
- **Axis**: Choices: X; Y; Z. Starts as Y.
- **Twist per unit**: Degrees of turn for every scene unit along the axis. Inexact distance: the tracer takes smaller steps. Starts at 45 degrees. Goes from -360 to 360.
- **Bend per unit**: Degrees of bend for every scene unit along the axis. Inexact distance: the tracer takes smaller steps. Starts at 30 degrees. Goes from -360 to 360.
- **Amount**: How far the surface moves in and out. Inexact distance: the tracer takes smaller steps. Starts at 0.1. Goes from -1 to 1.
- **Noise size**: Bumps per scene unit. Starts at 2. Goes from 0.1 to 20.
- **Animate**: Times the noise comes back to where it started, per loop (whole) or per second. 0 = still. Starts at 0 cycles per loop, or per second (the unit button). Goes from -8 to 8, whole numbers only.

## Wires in

- [Shapes](../wires/sdf.md) _(needed)_: A solid 3D shape made from math (it can be combined and carved).

## Wires out

- [Modified](../wires/sdf.md): A solid 3D shape made from math (it can be combined and carved).

## Connect next

- [SDF Scene](sdf-scene.md)
- [SDF Shape](sdf-shape.md)
- [SDF Transform](sdf-transform.md)
