# Lakes

_Terrain_

Fills every basin of the land with a flat lake, up to where it would spill over. The land itself is not changed.

## How to use

1. Wire a terrain (Mountains is a good start) into Terrain. The viewer shows the lakes in blue.
2. Smallest lake: raise it to ignore little puddles and keep only the real lakes (judged by how deep the lake gets). Fill amount: 1 fills each lake to the brim, lower leaves it part empty.
3. To see the lakes in 3D, wire Lakes (a mask, white where the water is) into a colour node such as Terrain Colors’ River mask. Terrain 3D’s Water takes one flat sea level only, so it cannot show lakes at different heights. Under Advanced, Lake surface is the land with the lakes filled flat: wire it into Terrain 3D to see flat lake tops.
4. Putting two lands side by side (Move X 0 and 1)? Tick Seamless edges under Advanced so the result carries across the edge without a seam. Very big lands (Ultra, Huge) always do this.

## Needs to be wired

- **Terrain** _(needed)_: The land to fill, e.g. from Mountains.

## In more detail

Finds every hollow in the land and fills it with water up to the lowest point of its rim, like rain filling the valleys. Gives you a picture of where the lakes are.

## Settings

- **Smallest lake**: Hollows whose deepest point is shallower than this stay dry. 0 = every dent fills, 1 = only the deepest lakes. Starts at 0.3. Goes from 0 to 1.
- **Fill amount**: 1 = every lake is full to the lowest point of its rim. Lower leaves the lakes part empty. Starts at 1. Goes from 0 to 1.
- **Quality** _(advanced)_: How many passes the filling makes over the land. Raise it if a lake looks cut off or tilted; 12 is enough for most land. Starts at 12. Goes from 4 to 40, whole numbers only.
- **Seamless edges** _(advanced)_: Turn on when this land sits next to another chunk (Move X 1, Move Y 1 ...): the result then carries across the edge with no seam. Takes about 4 to 9 times longer. Very big lands do it automatically. A switch, off to start with.

## Wires in

- [Terrain](../wires/terrain.md) _(needed)_: A landscape height map.

## Wires out

- [Terrain](../wires/terrain.md): A landscape height map.
- [Preview](../wires/image.md): A picture (one frame of a picture or video).
- [Lakes](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).
- [Lake surface](../wires/terrain.md): A landscape height map.

## Connect next

- [Mountains](terrain-mountains.md)
- [Coastline](terrain-coastline.md)
- [Terrain Colors](land-colors.md)
- [Rivers](terrain-rivers.md)
- [Terrain 3D](terrain-3d.md)
