# Set Attribute

_Points_

Paints or sizes every point. Other nodes (like Delete by Rule) can then use that value.

## How to use

1. Wire any points (or a 3D model, path or terrain) into Points.
2. Pick what to set: Color, Size, or Custom with a name of your own.
3. Pick How: one value for all, or by height, distance from the centre, random, or (for points from Simulate Points) by age or speed.
4. For Color the gradient is used (or wire a Gradient into Colors from to use your own colors, pictures included); for the others it runs From the first number To the second.

## In more detail

Gives every point a color, a size, or a value of your own, the same for all or by height, distance from the centre, or at random.

## Settings

- **Set**: Choices: Color; Size; Custom…. Starts as Color.
- **Name**: Your own name for the value. Other nodes pick it by this name. Text, starting as "mine".
- **How**: Choices: By height; The same for all; By distance from centre; Random; By age; By speed. Starts as By height.
- **Color**: A color, starting at #ffffff.
- **Gradient**: Lowest, nearest, newest or slowest gets the first color, the other end gets the last. A list of colors (3 to start with).
- **Value**: Starts at 0.05. Goes from -1000 to 1000.
- **From**: Value at the lowest, nearest or smallest end. Starts at 0.02. Goes from -1000 to 1000.
- **To**: Value at the highest, farthest or largest end. Starts at 0.15. Goes from -1000 to 1000.
- **Only selected**: On: only points picked with Select Points are changed (a soft pick changes them less). The others stay exactly as they are. A switch, off to start with.
- **Selection name** _(advanced)_: Which pick to use, when you made more than one with Select Points. Normally leave it as it is. Text, starting as "selected".
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Colors from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Connect next

- [Delete by Rule](delete-points.md)
- [Jitter](jitter-points.md)
