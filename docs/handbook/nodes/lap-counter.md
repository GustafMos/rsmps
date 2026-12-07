# Lap Counter

_Game_

Tells you which lap the car is on, how far round the track it is, and when the race is over.

## How to use

1. Wire a Race Track's Track and a Drive's Motion into this node.
2. Set how many Laps the race has.
3. Open the Game page and press Play. Lap, Progress and Finished are numbers you can wire into other nodes.

## In more detail

Counts the laps of your car on a Race Track. Wire the Track from the Race Track and the Motion from Drive, then press Play on the Game page. It only counts laps driven the right way round: reversing over the start line does not count.

## Settings

- **Laps**: How many laps the race has. Starts at 3. Goes from 1 to 99, whole numbers only.
- **Advanced outputs**: Shows Lap time and Best lap on the node. A switch, off to start with.

## Wires in

- [Track](../wires/track.md) _(optional)_: A closed race road (its center line and width).
- [Motion](../wires/motion.md) _(optional)_: Where a 3D object is and how it is turned (position, rotation, size).

## Wires out

- [Lap](../wires/number.md): A single number.
- [Progress](../wires/number.md): A single number.
- [Finished](../wires/number.md): A single number.
- [Lap time](../wires/number.md): A single number.
- [Best lap](../wires/number.md): A single number.

## Connect next

- [Race Track](race-track.md)
- [Drive](drive.md)

## See it working

These templates use it. Open one and press play.

- **Trippy Kart** (template): A neon kart race: drive the twisty road, grab the rainbow gems and finish 3 laps.
