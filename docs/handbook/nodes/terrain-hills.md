# Hills

_Terrain_

Makes gentle rolling countryside: round hills, soft dips, no sharp rock.

## How to use

1. Add it. The viewer shows the hills from above.
2. Wire Terrain into a Terrain 3D node to see them in 3D.
3. Change Seed for other hills, Hill size for wider or tighter hills, Roughness for bumpier ground.
4. Tip: Hills are a good base under Mountains or a Terrain Shape.

## In more detail

Soft rolling hills and meadows. Add it and you see the land from above; wire it into Terrain 3D to see it in 3D.

## Settings

- **Hill size**: How wide the hills are. 1 = about four hills across the land. Starts at 1. Goes from 0.2 to 5.
- **Roughness**: 0 = smooth as a blanket, 1 = lumpy ground. Starts at 0.35. Goes from 0 to 1.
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
- [Mountains](terrain-mountains.md)
- [Dunes](terrain-dunes.md)

## See it working

These templates use it. Open one and press play.

- **Mountain from a model** (template): A rock is pressed into rolling hills like a stamp, then rain weathers it into a mountain. Swap the Rock for any 3D shape, or move and size it on Terrain Stamp.
- **Walk the hills** (template): Walk a person over hills with the camera behind them. Arrow keys or the on-screen stick walk, Shift runs, Space jumps.
