# Follow Path

_Curves & Paths_

Moves something along a Path, over and over, and turns it to face where it is heading. The result is a Motion wire.

## How to use

1. Wire a Path into Path (from Draw Path or 3D Path).
2. Wire the Motion output into the Motion socket of a 3D Object or 3D Character. It now rides the path.
3. Laps is how many times it goes round per loop. Turn off Face forward to keep it upright and not turning. For a car or a board on springs, wire Body motion into the body and Motion into the wheels (Suspension, under Advanced settings, sets how soft).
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
- **Timing**: Fit the loop: the whole trip takes the loop. Real gravity: it rolls as fast as a real thing would (set Units per metre), with Once or a closed path. Choices: Fit the loop; Real gravity. Starts as Fit the loop.
- **Speed**: 1 = real speed, 0.4 = slow motion. Starts at 1. Goes from 0 to 100.
- **Units per metre**: How long a metre is in the path's numbers: 1 for scene units as metres, 100 when you work in centimetres. Starts at 1. At least 0.
- **Start speed**: Path units per second it sets off with. 0 = a small push. Starts at 0. At least 0.
- **Wait** _(advanced)_: Seconds it stands still before it goes. Starts at 0 seconds. Goes from 0 to 3600.
- **Stop by** _(advanced)_: It coasts to a stop and stands from this second on. 0 = off. Starts at 0 seconds. Goes from 0 to 3600.
- **Slow down over** _(advanced)_: With Stop by: the last part of the trip it slows down over (0.35 = the last third). Starts at 0.35. Goes from 0 to 0.9.
- **Suspension** _(advanced)_: For the Body motion output: how softly the body hangs on its springs. It dips, pitches and leans as the path tips and the speed changes. Starts at 0.5. Goes from 0 to 1.
- **Extra moves** _(advanced)_: Turns added on the way, one per line: when pitch roll yaw lift. "when" is 0 to 1 of the loop, or seconds like 1.5s. A manual: 0.3 0, 0.45 18, 0.7 18, 0.85 0. Text.
- **Face forward**: Turns the object to point along the path (also up and down on climbs). A switch, on to start with.
- **Up**: Which way is up for the thing riding. World keeps it upright. Path carries its up along the curve: a board stays on a ramp, also where it goes straight up or down. Choices: World; Path. Starts as World.
- **Wheelbase**: For vehicles: the distance between the two axles. Each follows the path on its own, so the body pitches smoothly over bumps and ramps. 0 = off. Starts at 0. At least 0.
- **Wheel radius**: With a wheelbase: the path is then the ground the wheels touch, on curves and ramps too. Build the thing with the bottom of its wheels at height 0. 0 = off. Starts at 0. At least 0.
- **Lean into turns** _(advanced)_: 0 = stays level, 1 = leans like a bike on a bend. Starts at 0. Goes from 0 to 1.

## Wires in

- [Path](../wires/path.md) _(needed)_: A curve or route through space (drawn on the picture or a 3D path) that things can follow.

## Wires out

- [Motion](../wires/motion.md): Where a 3D object is and how it is turned (position, rotation, size).
- [Body motion](../wires/motion.md): Where a 3D object is and how it is turned (position, rotation, size).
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
