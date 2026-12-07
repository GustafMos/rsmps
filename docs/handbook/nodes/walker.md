# Walker

_Input_

Moves a person around: forward and back, turning, running and jumping. With a terrain wired in, the feet follow the hills. It remembers where the person is while the game plays.

## How to use

1. Wire a Controller's Steer into Turn and Gas into Walk. For jumping and running, turn on Advanced outputs on the Controller and wire Button A into Jump and Button B into Run.
2. Wire Hills or Mountains into a Place the land node, then wire that node into both Terrain 3D and this node. The person walks on exactly what Terrain 3D draws, also after you add terrain edits in front of Place the land. (A plain terrain wired straight in works too, but then Land width and height below must be typed by hand.)
3. Wire this node's Motion into a 3D Character's Motion socket. To follow the person with a Camera, turn on Advanced outputs, then wire Position into the Camera's Look-at and Chase angle into its Angle around.
4. Open the Game page and press Play. Up or W walks, left and right turn, Shift runs, Space jumps.

## In more detail

Walks a person over the ground. Wire the Controller in, wire Motion into a 3D Character, then press Play on the Game page. With a terrain wired in the person climbs hills and jumps, and stays inside the land.

## Settings

- **Turn**: Left is -1, right is 1. Wire a Controller's Steer here. Starts at 0. Goes from -1 to 1.
- **Walk**: Forward is 1, backwards is -1 (slower). Wire a Controller's Gas here. Starts at 0. Goes from -1 to 1.
- **Jump**: A press (1) jumps. Wire a Controller's Button A here. Starts at 0. Goes from 0 to 1.
- **Run**: Held (1) the person runs. Wire a Controller's Button B here. Starts at 0. Goes from 0 to 1.
- **Walk speed**: Scene units per second. A person is about 1.5 units tall. Starts at 1.6. Goes from 0.1 to 20.
- **Run speed**: Starts at 4.5. Goes from 0.1 to 30.
- **Jump height**: How high a jump goes, in scene units. Starts at 1. Goes from 0 to 10.
- **Turn speed**: Degrees per second at full left or right. Starts at 140 degrees. Goes from 10 to 720.
- **Land width** _(advanced)_: Only used when a plain terrain (not one that went through Place the land) is wired. The same number as Width in Terrain 3D. The person stays inside this square. Starts at 6. Goes from 0.5 to 1000.
- **Land height** _(advanced)_: Only used with a plain terrain. The same number as Height in Terrain 3D: how tall the mountains are. Starts at 1.5. Goes from 0 to 200.
- **Land Move X** _(advanced)_: The same as Move X in Terrain 3D. Starts at 0. Goes from -500 to 500.
- **Land Move Y** _(advanced)_: The same as Move Y in Terrain 3D. Starts at 0. Goes from -20 to 20.
- **Land Move Z** _(advanced)_: The same as Move Z in Terrain 3D. Starts at 0. Goes from -500 to 500.
- **Start left-right**: Starts at 0. Goes from -1000 to 1000.
- **Start forward**: Away from the camera is positive. Starts at 0. Goes from -1000 to 1000.
- **Start direction**: 0 walks away from the camera. Positive turns right. Starts at 0 degrees. Goes from -360 to 360.
- **Advanced outputs**: Shows Position and Chase angle on the node, to wire into a Camera. A switch, off to start with.

## Wires in

- [Land](../wires/terrain.md) _(optional)_: A landscape height map.

## Wires out

- [Motion](../wires/motion.md): Where a 3D object is and how it is turned (position, rotation, size).
- [Position](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Chase angle](../wires/number.md): A single number.

## Connect next

- [Controller](game-controller.md)
- [3D Character](character-3d.md)
- [Place the land](terrain-place.md)
- [Terrain 3D](terrain-3d.md)
- [3D Camera](camera.md)

## See it working

These templates use it. Open one and press play.

- **Walk the hills** (template): Walk a person over hills with the camera behind them. Arrow keys or the on-screen stick walk, Shift runs, Space jumps.
