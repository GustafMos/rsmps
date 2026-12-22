# Path Camera

_Curves & Paths_

A virtual camera that travels along a Path. Wire its Camera output into a 3D Object, and that object is seen from the moving camera.

## How to use

1. Wire a Path into Path (a 3D Path with Circle gives a camera that orbits). Laps is how many times it goes round per loop; Height lifts the camera above the path.
2. Wire the Camera output into the Camera socket of each 3D Object you want to see from it.
3. Choose where it looks: ahead along the path, or at a point (set Look at to the middle of your objects).
4. To keep the camera on a moving object, wire the same Motion that moves it into Look at, or press "Point the camera at this" on the object.

## In more detail

A camera that flies along a Path, looking ahead or at a point you choose. Wire it into the Camera of your 3D objects to fly through them.

## Settings

- **Looks**: Choices: Ahead along the path; At a point. Starts as Ahead along the path.
- **Look-at X**: Starts at 0. Goes from -60 to 60.
- **Look-at Y**: Starts at 0. Goes from -60 to 60.
- **Look-at Z**: Starts at 0. Goes from -60 to 60.
- **Laps**: Trips per loop (whole, so the loop closes exactly) or per second. On a path with two ends, one trip is there and back. Starts at 1 cycles per loop, or per second (the unit button). Goes from 0 to 16, whole numbers only.
- **At the ends**: Choices: Ping-pong; Once. Starts as Ping-pong.
- **Starts at**: Where on the path it begins: 0 = the start, 1 = the end. Starts at 0. Goes from 0 to 1.
- **Lift above path**: Lifts the camera up from the path. Starts at 0. Goes from -20 to 20.
- **Wide view**: How wide the lens sees. Bigger = wider. Starts at 55 degrees. Goes from 5 to 140.
- **Tilt the horizon** _(advanced)_: Starts at 0 degrees. Goes from -180 to 180.

## Wires in

- [Path](../wires/path.md) _(needed)_: A curve or route through space (drawn on the picture or a 3D path) that things can follow.
- [Look at](../wires/motion.md) _(optional)_: Where a 3D object is and how it is turned (position, rotation, size).
- [Focus on](../wires/motion.md) _(optional)_: Where a 3D object is and how it is turned (position, rotation, size).

## Wires out

- [Camera](../wires/camera.md): A 3D camera: the point of view, field of view and what it carries with it.
- [Focus distance](../wires/number.md): A single number.

## Connect next

- [3D Path](path-3d.md)
- [Follow Path](follow-path.md)
- [3D Camera](camera.md)

## See it working

These templates use it. Open one and press play.

- **Fly-through camera** (template): A camera flies down a straight route past some 3D objects, looking ahead as it goes, and comes back. Change the route on 3D Path, or the objects in each 3D Object.
