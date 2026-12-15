# Attribute Transfer

_Points_

Each point looks for the nearest point in the second set (From) and takes its color. Points with nobody close keep what they had.

## How to use

1. Wire the points that receive into Points, and the points that give into From (for example points made from a picture).
2. Tick what to copy: Color, Size, Direction. Type other value names, separated by commas, under Other values.
3. Reach is how far to look (0 works it out for you). Soft edge fades the copy out toward the edge of the reach.
4. Advanced: Strength lowers the whole effect, and Average nearest takes the mean of a few givers for a smoother result.

## Needs to be wired

- **Points** _(needed)_: Wire the points that receive into Points.
- **From** _(needed)_: Wire the points that give into From.

## In more detail

Gives each point the color (or size, direction, or a value of your own) of the nearest point of a second set of points, fading out with distance. Paint a cloud with another cloud, or a flat set of points from a picture onto a 3D shape.

## Settings

- **Color**: Copy the color. A switch, on to start with.
- **Size**: Copy the size of the dot. A switch, off to start with.
- **Direction**: Copy which way the point faces. A switch, off to start with.
- **Other values**: Names of other values to copy, separated by commas, for example speed, heat. Only names the From points carry are copied. Text.
- **Reach**: How far to look for a giving point, in scene units. 0 = worked out from how the From points are spread. Starts at 0. Goes from 0 to 1000.
- **Soft edge**: 0 = full copy up to the reach, then none. 1 = fades smoothly from the giving point out to the reach. Starts at 0.5. Goes from 0 to 1.
- **Strength** _(advanced)_: 1 = the full value. Lower mixes it with what the point had. Starts at 1. Goes from 0 to 1.
- **Average nearest** _(advanced)_: How many of the nearest giving points are averaged. 1 = just the nearest. Starts at 1. Goes from 1 to 8, whole numbers only.

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [From](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Wires out

- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Connect next

- [Smooth Points](smooth-points.md)
- [Set Attribute](set-point-value.md)
- [Count Nearby](count-nearby.md)
- [Select Points](select-points.md)
