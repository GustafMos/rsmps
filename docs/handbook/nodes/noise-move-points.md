# Noise Move

_Points_

Moves every point with a smooth swirling pattern. Points close together move together.

## How to use

1. Wire any points (or a 3D model, path or terrain) into Points.
2. Strength is how far they get pushed. Size of swirls is how wide each swirl is.
3. Set Speed above 0 to make the swirls flow. Counted per loop it is whole cycles, so it repeats exactly.
4. Change Seed for a different pattern.

## In more detail

Pushes points around with soft swirling noise, so a shape becomes wavy or cloudy.

## Settings

- **Strength**: How far points are pushed, in scene units. Starts at 0.5. Goes from 0 to 50.
- **Size of swirls**: Small = tight ripples. Large = slow broad waves. Starts at 2. Goes from 0.01 to 100.
- **Speed**: Cycles per loop (whole) or per second. 0 keeps it still. Starts at 0 cycles per loop, or per second (the unit button). Goes from 0 to 16, whole numbers only.
- **Only selected**: On: only points picked with Group Points are changed (a soft pick changes them less). The others stay exactly as they are. A switch, off to start with.
- **Selection name** _(advanced)_: Which pick to use, when you made more than one with Group Points. Normally leave it as it is. Text, starting as "selected".
- **Seed**: A different number gives a different pattern. Starts at 1. Goes from 0 to 9999, whole numbers only.

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Wires out

- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Connect next

- [Jitter](jitter-points.md)
- [Attractor](attract-points.md)
