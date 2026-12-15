# Merge Close Points

_Points_

Points closer than the distance become one point. Fewer points, same shape.

## How to use

1. Wire any points into Points.
2. Set Closer than: points nearer than this are merged. 0 works out a small distance for you.
3. Each merged point sits at the average place and takes the average color and values of the ones it replaced.
4. The How many left output (wire it into a number to read it) says how many points remain. On a surface, triangles that fold flat are removed.

## Needs to be wired

- **Points** _(needed)_: Wire Points in (for example from To Points).

## In more detail

Turns points that sit closer together than a distance into one point (at their average place, with the average color and values). Thins a crowded cloud and welds a surface.

## Settings

- **Closer than**: Points nearer than this are merged, in scene units. 0 = about half the usual gap between points. Starts at 0. Goes from 0 to 1000.

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Wires out

- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [How many left](../wires/number.md): A single number.

## Connect next

- [Delete by Rule](delete-points.md)
- [Smooth Points](smooth-points.md)
- [Count Nearby](count-nearby.md)
