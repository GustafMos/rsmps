# Point Expression

_Points_

Runs your short lines for every point. Each line sets one value from a sum, for example  y = y + sin(x * 3) * 0.2  lifts each point by a wave.

## How to use

1. Wire any points into Points. They start to wave straight away. Open Examples to start from another one.
2. Each line is  name = sum,  using + - * / ^, brackets and  a < b ? this : that.  Change x y z (place), r g b a (colour), size, nx ny nz (facing), age, or a new name of your own (a name starting with _ is a helper).
3. Read index, count, time, frame, phase (0 to 1 round the loop), height01 width01 depth01, selected. Words: sin cos abs floor min max clamp mix smoothstep sqrt pow atan2 length dist, rand(id), noise(x, y, z) and more.
4. Use  phase * tau  in sin() for a perfect loop. A wrong line is named and the points pass through. Tick Only selected to use a Select Points pick. Up to about a million points.

## In more detail

Type a few short lines that run for every point, like y = y + sin(x * 3) * 0.2, to move, colour or size them. Pick an example to start.

## Settings

- **Lines to run**: One line per step: name = sum. For example y = y + sin(x * 3) * 0.2. Open Examples to start from one. See How to use for every word. Text, starting as "y = y + sin(x * 3 + phase * tau) * 0.2".
- **Only selected**: On: only points picked with Select Points are changed (a soft pick changes them less). The others stay exactly as they are. A switch, off to start with.
- **Selection name** _(advanced)_: Which pick to use, when you made more than one with Select Points. Normally leave it as it is. Text, starting as "selected".

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Wires out

- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Connect next

- [Set Attribute](set-point-value.md)
- [Jitter](jitter-points.md)
- [Noise Move](noise-move-points.md)
- [Select Points](select-points.md)
