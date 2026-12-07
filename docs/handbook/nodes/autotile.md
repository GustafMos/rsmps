# Autotile

_Pixel Art_

Builds a full terrain tileset from five source pieces drawn in a row (center, edge, outer corner, inner corner, single): the 47-tile "blob" set or the 16-tile edge set, laid out in a.

## How to use

1. Wire a picture into Pieces.
2. Change Input, Tileset and Tile size in the panel until it looks right. Input: Five equal squares in one row: center, edge, outer corner, inner corner, single.
3. Its outputs are Tileset, Tiles and Columns: wire the ones you need into the nodes that use them.

## Needs to be wired

- **Pieces** _(needed)_: Wire a picture here.

## In more detail

Builds a full terrain tileset from five source pieces drawn in a row (center, edge, outer corner, inner corner, single): the 47-tile "blob" set or the 16-tile edge set, laid out in a documented grid. Every tile is put together from quarter tiles of the pieces, turned by whole quarter turns, so the pieces must be drawn with the edge on top and the corners at the top left. Pair it with Tileset Map to paint a terrain picture from a mask.

## Settings

- **Input**: Five equal squares in one row: center, edge, outer corner, inner corner, single. Choices: From 5 pieces. Starts as From 5 pieces.
- **Tileset**: 47: every combination of 8 neighbors that looks different, 8 columns x 6 rows in ascending mask order. 16: the four edges only, 4 x 4, tile number = N + 2 E + 4 S + 8 W. Choices: 47 tile blob; 16 tile edge. Starts as 47 tile blob.
- **Tile size**: Art pixels per tile. 0 = the height of the pieces picture. Starts at 0 pixels. Goes from 0 to 1024, whole numbers only.
- **Spacing**: Empty pixels between tiles in the output. Starts at 0 pixels. Goes from 0 to 32, whole numbers only.

## Wires in

- [Pieces](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Tileset](../wires/image.md): A picture (one frame of a picture or video).
- [Tiles](../wires/number.md): A single number.
- [Columns](../wires/number.md): A single number.

## Connect next

- [Tileset Map](tileset-map.md)
- [Make Seamless](make-seamless.md)
- [Pixel Outline](pixel-outline.md)
