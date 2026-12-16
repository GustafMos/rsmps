# From Points

_Points_

Turns points back into something you can use in the 3D nodes or follow along: a 3D Model or a Path.

## How to use

1. Wire Points in (for example from To Points, then through Jitter or Noise Move).
2. Wire 3D Model into a 3D Scene. Points that came from a model rebuild that model; other points become a small shape each.
3. Shape size sets how big each small shape is (0 = from the points' own size).
4. Wire Path into Follow Path or Path Camera to travel through the points in order.

## Needs to be wired

- **Points** _(needed)_: Wire Points in (for example from To Points).

## In more detail

Turns points back into a 3D model (the original model with its points moved, or a small shape for each point) or into a path that joins the points in order.

## Settings

- **Shape size**: Only for points that did not come from a model: the size of the small shape on each point. 0 = the point's own size. Starts at 0. Goes from 0 to 10.

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Wires out

- [3D Model](../wires/model.md): A real 3D model made of meshes.
- [Path](../wires/path.md): A curve or route through space (drawn on the picture or a 3D path) that things can follow.
- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [To Points](to-points.md)
- [Draw Points](draw-points.md)
- [3D Scene](scene-3d.md)
