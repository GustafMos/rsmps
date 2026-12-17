# Fragment Grid

_Transform_

Cuts a picture or a word into a grid of tiles. Each tile shows its own shifted, squeezed or rotated copy, so the subject repeats in steps, like fragmented lettering on a poster.

## How to use

1. Wire a picture, or a Text node for fragmented lettering, into Image.
2. Change Tiles across, Squeeze and Grid shift until it looks right.
3. Rotate tiles, Random motion and Speed make it move.
4. Set Tile material to Glass for tiles that look like cut glass; Refraction and Bevel then appear.

## Needs to be wired

- **Image** _(needed)_: Wire a picture or a Text node here.

## In more detail

Cuts a picture (or lettering from a Text node) into a grid of tiles. Each tile shows a shifted, squeezed or rotated copy of the picture, so the subject repeats in steps across the tiles, with straight, sawtooth or triangle edges. Wobbles in a perfect loop. Tile material Glass makes every tile bend the picture a little like a pane of cut glass, with a bright top-left edge and a faint shine.

## Settings

- **Tiles across**: How many tiles fit across the picture. Rows follow so the tiles stay square. Starts at 10. Goes from 1 to 80, whole numbers only.
- **Squeeze**: 0 = the picture looks normal. 1 = every tile shows the same piece. In between, the subject repeats and shrinks in steps. Starts at 0.5. Goes from 0 to 1.
- **Grid shift X**: Each column further from the center slides its piece sideways by this much of a tile. Starts at 0.15. Goes from -1 to 1.
- **Grid shift Y**: Each row further from the center slides its piece up or down by this much of a tile. Starts at 0. Goes from -1 to 1.
- **Stretch Y**: Squashes (below 1) or stretches (above 1) what each tile shows, up and down. Starts at 1. Goes from 0.1 to 4.
- **Zoom in tiles**: Makes what each tile shows bigger or smaller. Starts at 1. Goes from 0.1 to 8.
- **Rotate tiles**: Turns what each tile shows around the middle of the tile. Starts at 0 degrees. Goes from -180 to 180.
- **Edges**: Square: plain tiles. Sawtooth / Triangles: each tile is cut along a diagonal and its second half is shifted, giving jagged edges. Choices: Square; Sawtooth; Triangles. Starts as Sawtooth.
- **Random motion**: How much every tile is nudged and turned on its own. 0 = none. Starts at 0. Goes from 0 to 1.
- **Speed**: Whole wobbles per loop; 0 = still. Starts at 0 cycles per loop. Goes from -16 to 16, whole numbers only.
- **Tile material**: Flat: plain tiles. Glass: every tile bends the picture a little, like a pane of cut or reeded glass, with a bright top-left edge, a soft dark bottom-right edge and a faint shine. Choices: Flat; Glass. Starts as Flat.
- **Refraction**: How much each glass tile bends the picture behind it. Edges bend more than the middle. 0 = clear. Starts at 0.4. Goes from 0 to 1.
- **Bevel**: How wide the lit and shaded rim of each glass tile is, as a share of the tile. Starts at 0.12. Goes from 0.02 to 0.5.
- **Center** _(advanced)_: The tile grid and the Squeeze are centered here. Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1). Each goes from -1 to 2.
- **Seed** _(advanced)_: Another number gives another random pattern. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Past the edge** _(advanced)_: What a tile shows when it looks past the edge of the picture. Choices: Repeat; Mirror; Clear. Starts as Mirror.
- **Red**: A switch, on to start with.
- **Green**: A switch, on to start with.
- **Blue**: A switch, on to start with.
- **Alpha**: A switch, on to start with.
- **Brightness from**: 0 to 1 = everything. 0 to 0.3 = only the shadows. 0.7 to 1 = only the highlights. Starts at 0. Goes from 0 to 1.
- **Brightness to**: 0 to 1 = everything. 0 to 0.3 = only the shadows. Starts at 1. Goes from 0 to 1.
- **Softness**: How gently the edge of the brightness range fades. Starts at 0.05. Goes from 0 to 0.5.
- **Invert**: Flip what is affected: the brightness range and the mask. A switch, off to start with.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Kaleidoscope](kaleidoscope.md)
- [Array](array.md)
