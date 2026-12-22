# Follow Path

_Curves & Paths_

Moves something along a Path, over and over, and turns it to face where it is heading. The result is a Motion wire.

## How to use

1. Wire a Path into Path (from Draw Path or 3D Path).
2. Wire the Motion output into the Motion socket of a 3D Object or 3D Character. It now rides the path.
3. Laps is how many times it goes round per loop. Turn off Face forward to keep it upright and not turning.
4. On a path with two ends it goes there and back (or choose "Once"). "Starts at" slides where on the path it begins. Ease changes the speed: Gravity speeds up downhill. For wheels, wire Distance into a Group 3D. On a ramp that goes vertical, set Up to Path.

## In more detail

Makes a 3D object travel along a Path and turn to face the way it is going. Wire a Path in, then wire the Motion out into a 3D Object or 3D Character.

## Settings

- **Laps**: Trips per loop (whole, so the loop closes exactly) or per second. On a path with two ends, one trip is there and back. Starts at 1 cycles per loop, or per second (the unit button). Goes from 0 to 16, whole numbers only.
- **At the ends**: Closed loops just keep going round. An open path can go there and back, or run once from start to end. Choices: Ping-pong; Once. Starts as Ping-pong.
- **Starts at**: Where on the path it begins: 0 = the start, 1 = the end. Starts at 0. Goes from 0 to 1.
- **Reach the end** _(advanced)_: The last frame of the loop stands exactly on the end of the path. A switch, on to start with.
- **Ease**: How the speed changes over a trip. Gravity speeds up going down and slows going up, by the height of the path. Choices: Linear; Ease in; Ease out; Ease in out; Gravity. Starts as Linear.
- **Friction** _(advanced)_: With Gravity and Once: it loses speed the further it has rolled. Starts at 0. Goes from 0 to 0.95.
- **Face forward**: Turns the object to point along the path (also up and down on climbs). A switch, on to start with.
- **Up**: Which way is up for the thing riding. World keeps it upright. Path carries its up along the curve: a board stays on a ramp, also where it goes straight up or down. Choices: World; Path. Starts as World.
- **Wheelbase**: For vehicles: the distance between the two axles. Each follows the path on its own, so the body pitches smoothly over bumps and ramps. 0 = off. Starts at 0. At least 0.
- **Lean into turns** _(advanced)_: 0 = stays level, 1 = leans like a bike on a bend. Starts at 0. Goes from 0 to 1.

## Wires in

- [Path](../wires/path.md) _(needed)_: A curve or route through space (drawn on the picture or a 3D path) that things can follow.

## Wires out

- [Motion](../wires/motion.md): Where a 3D object is and how it is turned (position, rotation, size).
- [Position](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [How far along (0 to 1)](../wires/number.md): A single number.
- [Distance](../wires/number.md): A single number.

## Connect next

- [3D Path](path-3d.md)
- [Draw Path](draw-path.md)
- [Path Camera](path-camera.md)
- [Group 3D](group-3d.md)

## See it working

These templates use it. Open one and press play.

- **Cube riding a loop** (template): A cube rides round a loop and turns to face where it is going. Change the shape on 3D Path (oval, figure eight, spiral...), or wire a path from Draw Path instead.
- **Frozen in space** (template): A cube glides across a 3D room filmed by a slowly moving camera and leaves cube statues standing in the room behind it. Press play, then swap the cube for your own video.
