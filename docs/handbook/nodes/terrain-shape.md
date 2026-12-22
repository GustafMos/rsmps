# Terrain Shape

_Terrain_

Makes one clean landform you choose, with no bumps, so you can place it exactly where you want it.

## How to use

1. Add it and pick a Shape. The viewer shows it from above.
2. Wire Terrain into Terrain 3D to see it in 3D.
3. Size and Position place it; Softness makes its edge gentle or steep.

## In more detail

One smooth landform: a mountain, volcano, crater, island, flat-topped hill, valley, ramp or flat ground. Use it on its own or as the base you add detail to.

## Settings

- **Shape**: Choices: Mountain; Volcano; Crater; Island; Flat-topped hill; Valley; Ramp; Flat ground. Starts as Volcano.
- **Size**: How much of the land it covers. 1 = the whole width. Starts at 0.8. Goes from 0.05 to 2.
- **Position X**: 0 = left edge, 0.5 = middle, 1 = right edge. Starts at 0.5. Goes from -1 to 2.
- **Position Y**: 0 = far edge, 0.5 = middle, 1 = near edge. Starts at 0.5. Goes from -1 to 2.
- **Softness**: 0 = steep sides, 1 = gentle slopes. Starts at 0.5. Goes from 0 to 1.
- **Ground height**: How high the flat ground lies, to stamp shapes onto. Starts at 0.1. Goes from -0.3 to 1.6.
- **Detail**: How finely the land is made. More detail gives sharper small rocks and gullies but is slower. On a phone, Low or Medium. Ultra (4096) and Huge (8192) need a lot of graphics memory and time (Huge: minutes, about 1 GB); a device that cannot hold them makes the largest size it can. Choices: Low; Medium; High; Very high; Ultra; Huge. Starts as Medium.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Terrain](../wires/terrain.md): A landscape height map.
- [Preview](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Terrain 3D](terrain-3d.md)
- [Mountains](terrain-mountains.md)
- [Hills](terrain-hills.md)
