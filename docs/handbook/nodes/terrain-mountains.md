# Mountains

_Terrain_

Makes a whole mountain range out of nothing. It is the usual first node of a landscape.

## How to use

1. Add it. The viewer shows the range from above, lit from the top left.
2. Wire Terrain into a Terrain 3D node to see it as a 3D landscape with grass, rock and snow.
3. Change Seed for a different range, Mountain size for bigger or smaller peaks, Ridges for rounder or sharper crests.
4. Use Move X and Move Y to slide along the range and find a nice spot.

## In more detail

A mountain range: sharp ridges, peaks and valleys. Add it and you see the land from above; wire it into Terrain 3D to see it in 3D.

## Settings

- **Mountain size**: How big the mountains are. 1 = about three big peaks across the land. Starts at 1. Goes from 0.2 to 5.
- **Ridges**: 0 = rounded old mountains, 1 = knife-edge crests. Starts at 0.6. Goes from 0 to 1.
- **Roughness**: How much small rocky detail there is on the slopes. Starts at 0.5. Goes from 0 to 1.
- **Bend**: Makes the ridges wind and curl instead of running straight. Starts at 0.4. Goes from 0 to 1.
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
- [Terrain Shape](terrain-shape.md)

## See it working

These templates use it. Open one and press play.

- **Mountain landscape with lakes** (template): A turning mountain range with snowy peaks and lakes in the valleys, all made from black Terrain nodes. Change the Seed on Mountains for another range.
- **Ice-age mountains by the sea** (template): Mountains carved by glaciers, with snow on the heights, a sandy coast and a sea. Change the Seed on Mountains for another land, or move Sea level and Snow line.
