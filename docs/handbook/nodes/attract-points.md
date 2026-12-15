# Attract

_Points_

Moves every point part of the way toward a spot you pick. Wire a path to pull toward the path instead.

## How to use

1. Wire any points (or a 3D model, path or terrain) into Points.
2. Set Position to where they should be pulled. Strength 1 puts them right on it, 0.5 half way.
3. Set Reach to pull only points that are near. 0 pulls all of them.
4. Optional: wire a Path into Path to pull toward its nearest point instead.

## In more detail

Pulls points toward a position, or toward the nearest spot on a path.

## Settings

- **Position X**: Starts at 1.5. Goes from -100 to 100.
- **Position Y**: Starts at 0. Goes from -100 to 100.
- **Position Z**: Starts at 0. Goes from -100 to 100.
- **Strength**: 0 = no pull, 1 = every point lands on the spot. Starts at 0.5. Goes from 0 to 1.
- **Only selected**: On: only points picked with Select Points are changed (a soft pick changes them less). The others stay exactly as they are. A switch, off to start with.
- **Selection name** _(advanced)_: Which pick to use, when you made more than one with Select Points. Normally leave it as it is. Text, starting as "selected".
- **Reach**: Only points closer than this are pulled, the nearest the most. 0 = all points. Starts at 0. Goes from 0 to 100.

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Pull toward a path](../wires/path.md) _(optional)_: A curve or route through space (drawn on the picture or a 3D path) that things can follow.

## Wires out

- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Connect next

- [Noise Move](noise-move-points.md)
- [Jitter](jitter-points.md)
