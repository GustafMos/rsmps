# Pickups

_Game_

Puts things to collect on your road and counts the ones you pick up.

## How to use

1. Wire a Race Track's Track, the Motion from Drive, and the same 3D Camera your car uses.
2. Merge the Image over your road, under your car.
3. Open the Game page and press Play: drive through them. Wire Collected into a Score Text to show the count.

## In more detail

Shiny things to collect along a Race Track. They float, spin and change color. Drive through one and it vanishes and your count goes up; after a few seconds it comes back. Wire the Track, the car's Motion and your game camera, then press Play on the Game page.

## Settings

- **How many**: How many there are along the road. Starts at 12. Goes from 1 to 60, whole numbers only.
- **Shape**: Choices: Gem; Star; Ring; Orb. Starts as Gem.
- **Rainbow**: Every one has its own color, and the colors keep cycling. A switch, on to start with.
- **Color**: Used when Rainbow is off. A color, starting at #ffd933.
- **Size**: Bigger ones are also easier to pick up. Starts at 1.8. Goes from 0.3 to 4.
- **Spread**: 0 = all on the middle of the road, 1 = across the whole road. Starts at 0.7. Goes from 0 to 1.
- **Comes back after**: Seconds until a picked-up one is there again. 0 = never. Starts at 5 seconds. Goes from 0 to 120.
- **Seed**: Change it to put them in different places. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Advanced outputs**: Shows Just collected on the node. A switch, off to start with.

## Wires in

- [Track](../wires/track.md) _(optional)_: A closed race road (its center line and width).
- [Motion](../wires/motion.md) _(optional)_: Where a 3D object is and how it is turned (position, rotation, size).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Collected](../wires/number.md): A single number.
- [Just collected](../wires/number.md): A single number.

## Connect next

- [Race Track](race-track.md)
- [Drive](drive.md)
- [Score Text](score-text.md)

## See it working

These templates use it. Open one and press play.

- **Trippy Kart** (template): A neon kart race: drive the twisty road, grab the rainbow gems and finish 3 laps.
