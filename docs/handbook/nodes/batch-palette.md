# Batch Palette

_Pixel Art_

One palette for a whole set of sprites, so a character set shares its colors.

## How to use

1. It already works on its own. To feed it, wire a picture into Image.
2. Choose your file in Sprites. Change Read from, Clip samples and Color count in the panel until it does what you want.
3. Use the Palette output: wire it into a node that takes a color list.

## In more detail

One palette for a whole set of sprites, so a character set shares its colors. Pressing Process reads every image in Sprites and/or sampled frames of the wired clip once, pools their colors and extracts a single palette that is saved with the project. Until then it shows the palette of the current picture alone. Wire it into Palette Lock, Dither, Quantize or Palette Swap.

## Settings

- **Read from**: Choices: Sprites files; Wired clip frames; Both; Every batch item. Starts as Sprites files.
- **Sprites**: The pictures that share the palette (every one is read once). Your own files: drop them on the node or choose them here.
- **Clip samples**: How many moments of the wired clip are read, evenly spread over the project length. With Every batch item: moments per item (fewer when there are very many items; at most 1200 pictures in all). Starts at 12. Goes from 1 to 240, whole numbers only.
- **Color count**: Starts at 16. Goes from 2 to 256, whole numbers only.
- **Method**: Choices: K-means; Median cut. Starts as K-means.
- **Order**: Choices: As found; By lightness. Starts as By lightness.

## Wires in

- [Image](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Palette](../wires/palette.md): A list of colors.

## Connect next

- [Palette](palette.md)
- [Palette Lock](palette-lock.md)
- [Dither](dither.md)
