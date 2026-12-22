# Cliffs

_Terrain_

Steep slopes become near-vertical cliffs, cut into layers of rock with ledges. Gentle land is not touched.

## How to use

1. Wire a terrain (Mountains is a good start) into Terrain, and Cliffs’ Terrain into Terrain 3D.
2. Steepness from: slopes steeper than this many degrees turn into cliffs. Lower = more cliffs.
3. Layers sets how many rock layers there are from bottom to top; Ledge depth makes the ledges flat shelves (high) or gentle steps (low). Roughness makes the layers uneven and the walls ragged. Seed gives a different pattern.
4. Breaks splits the walls into blocks with upright cracks and layers of unequal thickness. To colour the rock, wire Cliff mask into Terrain Colors (or any picture effect’s Mask).

## Needs to be wired

- **Terrain** _(needed)_: The land to cut cliffs into, e.g. from Mountains.

## In more detail

Turns the steep slopes into sheer rock faces with horizontal layers and ledges, like sandstone or limestone cliffs. Flat land stays as it is.

## Settings

- **Steepness from**: Slopes steeper than this turn into cliffs. Lower = more of the land becomes cliff. Starts at 40 degrees. Goes from 5 to 80.
- **Layers**: How many layers of rock from the lowest ground to the highest peak. Starts at 14. Goes from 2 to 60, whole numbers only.
- **Ledge depth**: High: flat shelves between sheer walls. Low: gentle steps. Starts at 0.7. Goes from 0 to 1.
- **Roughness**: Uneven layers and ragged walls. 0 = perfectly even layers. Starts at 0.4. Goes from 0 to 1.
- **Breaks**: Upright cracks, jointed blocks and layers of unequal thickness, so the walls look like broken rock. 0 = smooth layers. Starts at 0.5. Goes from 0 to 1.
- **Seed**: Another number gives a different pattern of layers and cracks. Starts at 1. Goes from 0 to 9999, whole numbers only.

## Wires in

- [Terrain](../wires/terrain.md) _(needed)_: A landscape height map.

## Wires out

- [Terrain](../wires/terrain.md): A landscape height map.
- [Preview](../wires/image.md): A picture (one frame of a picture or video).
- [Cliff mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Mountains](terrain-mountains.md)
- [Terraces](terrain-terraces.md)
- [Slope Mask](terrain-slope-mask.md)
- [Terrain 3D](terrain-3d.md)
