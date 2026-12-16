# Terrain Placement

_Terrain_

Makes the land a real size in the world (a person is about 1.5 wide units tall) and keeps drawing and walking in step.

## How to use

1. Wire your land (Hills, Mountains, or after any edits) into Terrain.
2. Set Width: 200 or more feels like a world to walk around in. Height sets how tall the hills are.
3. Wire Terrain onward into Terrain 3D (to see it) and into a Walker (to walk on it).

## Needs to be wired

- **Terrain** _(needed)_: The land to place.

## In more detail

Sets how big the land is and where it sits in the world. Wire it into Terrain 3D to draw it, and into a Walker so the person walks on exactly that ground.

## Settings

- **Width**: How wide the square of land is, in scene units. A person is about 1.5 units tall, so 200 is a big world. Starts at 200. Goes from 0.5 to 1000.
- **Height**: How tall the hills are, lowest ground to highest peak. Starts at 8. Goes from 0 to 200.
- **Move X** _(advanced)_: Starts at 0. Goes from -500 to 500.
- **Move Y** _(advanced)_: Up is positive. Starts at 0. Goes from -200 to 200.
- **Move Z** _(advanced)_: Away from the camera is positive. Starts at 0. Goes from -500 to 500.

## Wires in

- [Terrain](../wires/terrain.md) _(needed)_: A landscape height map.

## Wires out

- [Terrain](../wires/terrain.md): A landscape height map.

## Connect next

- [Terrain 3D](terrain-3d.md)
- [Walker](walker.md)
- [Hills](terrain-hills.md)

## See it working

These templates use it. Open one and press play.

- **Walk the hills** (template): Walk a person over hills with the camera behind them. Arrow keys or the on-screen stick walk, Shift runs, Space jumps.
