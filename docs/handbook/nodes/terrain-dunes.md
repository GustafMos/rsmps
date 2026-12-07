# Dunes

_Terrain_

Makes a desert of wind-blown sand dunes.

## How to use

1. Add it. The viewer shows the dunes from above.
2. Wire Terrain into a Terrain 3D node and pick the Desert look.
3. Wind direction turns the dunes. Wobble makes the crests curve like real dunes. Dune size makes them bigger or smaller.

## In more detail

Sand dunes shaped by the wind: long gentle slopes up, steep drops on the far side. Wire it into Terrain 3D with the Desert look.

## Settings

- **Dune size**: Distance from one dune to the next. 1 = about six dunes across the land. Starts at 1. Goes from 0.2 to 5.
- **Wind direction**: Where the wind blows from. 0 = from the far side toward you. Starts at 30 degrees. Goes from -180 to 180.
- **Wobble**: 0 = straight parallel dunes, 1 = curved, broken crests. Starts at 0.5. Goes from 0 to 1.
- **Seed**: Another number gives a different landscape of the same kind. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Move X**: Slides the land sideways, in tiles (1 = one whole tile). Starts at 0. Goes from -20 to 20.
- **Move Y**: Slides the land toward or away from you, in tiles. Starts at 0. Goes from -20 to 20.
- **Detail**: How finely the land is made. More detail gives sharper small rocks and gullies but is slower. On a phone, Low or Medium. Ultra (4096) and Huge (8192) need a lot of graphics memory and time (Huge: minutes, about 1 GB); a device that cannot hold them makes the largest size it can. Choices: Low; Medium; High; Very high; Ultra; Huge. Starts as Medium.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Terrain](../wires/terrain.md): A landscape height map.
- [Preview](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Terrain 3D](terrain-3d.md)
- [Hills](terrain-hills.md)
