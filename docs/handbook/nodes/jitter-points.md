# Jitter

_Points_

Nudges every point by a small random amount, so a clean shape looks rough or scattered.

## How to use

1. Wire any points (or a 3D model, path or terrain) into Points.
2. Raise Amount until it looks as rough as you like. It is in scene units.
3. Turn on Every frame to make the points tremble. It repeats every loop.
4. Change Seed for a different shake.

## In more detail

Shakes every point a little, in a random direction. Turn on Every frame to make them tremble.

## Settings

- **Amount**: How far each point may move, in scene units. Starts at 0.1. Goes from 0 to 20.
- **Seed**: A different number gives a different shake. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Only selected**: On: only points picked with Select Points are changed (a soft pick changes them less). The others stay exactly as they are. A switch, off to start with.
- **Selection name** _(advanced)_: Which pick to use, when you made more than one with Select Points. Normally leave it as it is. Text, starting as "selected".
- **Every frame**: Off: one fixed shake. On: the shake keeps changing and repeats every loop. A switch, off to start with.

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Wires out

- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Connect next

- [Noise Move](noise-move-points.md)
- [Attract](attract-points.md)
