# Tileset Map

_Pixel Art_

Paints a terrain picture from a mask: white = terrain.

## How to use

1. Wire a picture into Terrain and a picture into Tileset.
2. Change Tileset, Mask cell and Tile size in the panel until it looks right. Tileset: The layout of the wired tileset: the one Autotile writes.
3. Its outputs are Image, Cells X and Cells Y: wire the ones you need into the nodes that use them.

## Needs to be wired

- **Terrain** _(needed)_: Wire a picture here.
- **Tileset** _(needed)_: Wire a picture here.

## In more detail

Paints a terrain picture from a mask: white = terrain. The mask is cut into square map cells; for each terrain cell the eight neighbors give a bitmask, the bitmask picks a tile of the tileset (as made by Autotile: 47 blob or 16 edge layout) and that tile is drawn. A blobby mask becomes a properly edged terrain.

## Settings

- **Tileset**: The layout of the wired tileset: the one Autotile writes. Choices: 47 tile blob; 16 tile edge. Starts as 47 tile blob.
- **Mask cell**: Pixels of the mask per map cell. 1 = every mask pixel is one tile (draw the map at tile resolution); 16 = a 256 pixel mask makes a 16 x 16 map. Starts at 1 pixels. Goes from 1 to 512, whole numbers only.
- **Tile size**: Art pixels per tile in the tileset. 0 = worked out from the tileset width and its layout. Starts at 0 pixels. Goes from 0 to 1024, whole numbers only.
- **Spacing**: Empty pixels between tiles in the tileset. Starts at 0 pixels. Goes from 0 to 32, whole numbers only.
- **Outside map**: What counts as the neighbor past the map border: terrain makes the border cells continue off the picture without an edge. Choices: Empty; Terrain. Starts as Empty.
- **Cutoff**: A map cell is terrain when its mask brightness is above this. Starts at 0.5. Goes from 0.01 to 0.99.

## Wires in

- [Terrain](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Tileset](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Cells X](../wires/number.md): A single number.
- [Cells Y](../wires/number.md): A single number.

## Connect next

- [Autotile](autotile.md)
- [Sprite Shadow](sprite-shadow.md)
