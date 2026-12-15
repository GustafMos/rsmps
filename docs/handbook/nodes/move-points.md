# Transform Points

_Points_

Moves, turns and scales the points as one group. Pair it with Select Points to move only a part.

## How to use

1. Wire any points (or a 3D model, path or terrain) into Points.
2. Move slides them. Turn spins them, in degrees. Scale makes them bigger or smaller.
3. Turning and scaling happen around the middle of the points (Advanced: the scene origin, or stretch one way only).
4. To change only a part: put Select Points before this node, then tick Only selected.

## Needs to be wired

- **Points** _(needed)_: Wire Points in (for example from To Points).

## In more detail

Moves, turns and resizes a whole set of points, or just the ones picked with Select Points.

## Settings

- **Move X**: Sideways, in scene units. Starts at 0. Goes from -1000 to 1000.
- **Move Y**: Up, in scene units. Starts at 0. Goes from -1000 to 1000.
- **Move Z**: Toward you, in scene units. Starts at 0. Goes from -1000 to 1000.
- **Turn X**: Nods forward and back. Starts at 0 degrees. Goes from -3600 to 3600.
- **Turn Y**: Spins around the up line. Starts at 0 degrees. Goes from -3600 to 3600.
- **Turn Z**: Rolls like a clock hand. Starts at 0 degrees. Goes from -3600 to 3600.
- **Scale**: 1 = as it is, 2 = twice as big, 0.5 = half. Starts at 1. Goes from 0 to 1000.
- **Scale X** _(advanced)_: Stretches sideways only. Multiplies with Scale. Starts at 1. Goes from -1000 to 1000.
- **Scale Y** _(advanced)_: Stretches up and down only. Multiplies with Scale. Starts at 1. Goes from -1000 to 1000.
- **Scale Z** _(advanced)_: Stretches toward you only. Multiplies with Scale. Starts at 1. Goes from -1000 to 1000.
- **Pivot** _(advanced)_: Turning and scaling spin or grow the points around this spot. Choices: The middle of the points; The centre of the scene. Starts as The middle of the points.
- **Only selected**: On: only points picked with Select Points are changed (a soft pick changes them less). The others stay exactly as they are. A switch, off to start with.
- **Selection name** _(advanced)_: Which pick to use, when you made more than one with Select Points. Normally leave it as it is. Text, starting as "selected".

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Wires out

- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Connect next

- [Select Points](select-points.md)
- [Jitter](jitter-points.md)
- [Attract](attract-points.md)
