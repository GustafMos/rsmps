# Glacier

_Terrain_

Lets ice build up on the high ground, flow downhill and carve the valleys it flows through. You get the carved land, and a picture of where the ice lay.

## How to use

1. Wire a terrain (Mountains is a good start) into Terrain. The viewer shows the land with the ice in blue.
2. Move Ice line down for more ice, up for ice only near the peaks. Grinding sets how deep the ice digs: more gives wider, flatter valley floors.
3. Wire Terrain into Terrain 3D to see the carved land. The ice is gone from it: wire Ice (a mask, white where the ice lay) into a colour node to paint it white-blue, or tick Keep the ice under Advanced to leave the ice on the land.
4. Putting two lands side by side (Move X 0 and 1)? Tick Seamless edges under Advanced so the result carries across the edge without a seam. Very big lands (Ultra, Huge) always do this.

## Needs to be wired

- **Terrain** _(needed)_: The land to carve, e.g. from Mountains.

## In more detail

Rivers of ice flow down from the high ground and grind the land into wide, U-shaped valleys with smooth floors and steep walls. Gives mountains the look of an ice age.

## Settings

- **Ice line**: How high the ice starts to build up. 0 = ice on most of the land, 1 = only on the very highest peaks. Ice that flows below the line melts away. Starts at 0.6. Goes from 0 to 1.
- **Grinding**: How hard the ice wears the land. 0 = it hardly digs, 1 = wide, deep valleys with flat floors. Starts at 0.5. Goes from 0 to 1.
- **Ice growth** _(advanced)_: How fast new ice builds up. More makes thicker, longer glaciers. Starts at 0.5. Goes from 0 to 1.
- **Keep the ice** _(advanced)_: Off: the land is returned without the ice, so you see the valleys it carved. On: the ice stays on the land as a white-blue bulge. A switch, off to start with.
- **Seamless edges** _(advanced)_: Turn on when this land sits next to another chunk (Move X 1, Move Y 1 ...): the result then carries across the edge with no seam. Takes about 4 to 9 times longer. Very big lands do it automatically. A switch, off to start with.

## Wires in

- [Terrain](../wires/terrain.md) _(needed)_: A landscape height map.

## Wires out

- [Terrain](../wires/terrain.md): A landscape height map.
- [Preview](../wires/image.md): A picture (one frame of a picture or video).
- [Ice](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Mountains](terrain-mountains.md)
- [Snow](terrain-snow.md)
- [Erosion](terrain-erosion.md)
- [Terrain 3D](terrain-3d.md)

## See it working

These templates use it. Open one and press play.

- **Ice-age mountains by the sea** (template): Mountains carved by glaciers, with snow on the heights, a sandy coast and a sea. Change the Seed on Mountains for another land, or move Sea level and Snow line.
