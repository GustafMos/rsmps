# Snow

_Terrain_

Lays a blanket of snow over the land above a snow line. It stays on gentle ground and collects in hollows, and slips off steep rock.

## How to use

1. Wire a terrain (Mountains is a good start) into Terrain. The viewer shows the land with its snow.
2. Move Snow line down for a winter land, up for snow only on the highest peaks. Snow depth sets how much falls. Sun direction sets which side stays shady and gets more snow.
3. Wire Terrain into Terrain 3D to see it in 3D. Wire Snow (a mask, white where snow lies) into a colour or paint node to make the snow white. Under Advanced: how steep a slope may be before the snow slides off, and how much more lands on flat ground and on the shaded side.
4. Putting two lands side by side (Move X 0 and 1)? Tick Seamless edges under Advanced so the result carries across the edge without a seam. Very big lands (Ultra, Huge) always do this.

## Needs to be wired

- **Terrain** _(needed)_: The land to cover, e.g. from Mountains.

## In more detail

Covers the high ground with snow. Snow lies deep on flat ground and in hollows, thin on the sunny side, and slides off slopes that are too steep, so rock faces stay bare.

## Settings

- **Snow line**: How high the snow starts. 0 = snow almost everywhere, 1 = only on the very highest peaks. Starts at 0.5. Goes from 0 to 1.
- **Snow depth**: How much snow falls. 0 = none, 1 = a thick blanket that softens the shapes. Starts at 0.5. Goes from 0 to 1.
- **Sun direction**: Which way the sun is, seen from above: 0 = the far edge, 90 = the right edge, 180 = the near edge. More snow stays on the side away from the sun. Starts at 315 degrees. Goes from 0 to 360.
- **Steepest slope** _(advanced)_: Snow slides off ground steeper than this. Powder snow holds about 40°; lower makes more bare rock. Starts at 40 degrees. Goes from 10 to 80.
- **Flat ground** _(advanced)_: 0 = the same snow everywhere, 1 = flat ground gets much more than slopes. Starts at 0.7. Goes from 0 to 1.
- **Shaded side** _(advanced)_: 0 = the sun makes no difference, 1 = the side away from the sun gets much more snow. Starts at 0.5. Goes from 0 to 1.
- **Seamless edges** _(advanced)_: Turn on when this land sits next to another chunk (Move X 1, Move Y 1 ...): the result then carries across the edge with no seam. Takes about 4 to 9 times longer. Very big lands do it automatically. A switch, off to start with.

## Wires in

- [Terrain](../wires/terrain.md) _(needed)_: A landscape height map.

## Wires out

- [Terrain](../wires/terrain.md): A landscape height map.
- [Preview](../wires/image.md): A picture (one frame of a picture or video).
- [Snow](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Mountains](terrain-mountains.md)
- [Glacier](terrain-glacier.md)
- [Terrain Colors](land-colors.md)
- [Terrain 3D](terrain-3d.md)

## See it working

These templates use it. Open one and press play.

- **Ice-age mountains by the sea** (template): Mountains carved by glaciers, with snow on the heights, a sandy coast and a sea. Change the Seed on Mountains for another land, or move Sea level and Snow line.
