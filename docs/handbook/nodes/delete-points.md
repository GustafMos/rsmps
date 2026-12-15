# Delete by Rule

_Points_

Throws away the points that match a rule and keeps the rest, with all their colors and values.

## How to use

1. Wire any points (or a 3D model, path or terrain) into Points.
2. Pick a rule under Delete. Selected points removes the points you picked with Select Points.
3. Set the number the rule asks for (a share, a height, a size).
4. On a surface, triangles that lose a point are removed too.

## In more detail

Removes points by a rule: a random share, above or below a height, outside a box or sphere, by a value of your own, or the ones picked with Select Points.

## Settings

- **Delete**: Choices: A random share; Below a height; Above a height; Outside a box; Outside a sphere; Value below a number; Value above a number; Selected points. Starts as A random share.
- **Share**: 0.5 deletes about half. Starts at 0.5. Goes from 0 to 1.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Height**: Up/down position in scene units. Starts at 0. Goes from -1000 to 1000.
- **Half width X**: Starts at 1. Goes from 0 to 1000.
- **Half height Y**: Starts at 1. Goes from 0 to 1000.
- **Half depth Z**: Starts at 1. Goes from 0 to 1000.
- **Radius**: Starts at 1. Goes from 0 to 1000.
- **Value name**: The name of a value the points carry, for example size or one made with Set Attribute. Text, starting as "size".
- **Selection name** _(advanced)_: Which pick to delete, when you made more than one with Select Points. Normally leave it as it is. Text, starting as "selected".
- **Number**: Starts at 0.1. Goes from -1000 to 1000.

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Wires out

- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Connect next

- [Set Attribute](set-point-value.md)
- [Jitter](jitter-points.md)
