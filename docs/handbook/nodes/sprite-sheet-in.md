# Sprite Sheet In

_Input_

Plays the cells of a sprite sheet as an animation, or hands each cell to the rest of the graph as a batch item. The sheet comes from a wired picture or a file.

## How to use

1. It already works on its own. To feed it, wire a picture into Sheet.
2. Choose your file in Sheet file. Change Slice by, Grid given as and Columns in the panel until it looks right.
3. Its outputs are Image, Frame and Count: wire the ones you need into the nodes that use them.

## In more detail

Plays the cells of a sprite sheet as an animation, or hands each cell to the rest of the graph as a batch item. The sheet comes from a wired picture or a file. Cells are found by a grid, by the transparent gaps between sprites, or from the JSON that Aseprite or TexturePacker (or this app's Output) writes next to the sheet, which also gives frame durations, trimmed offsets and named animations. The cell is delivered at its own size with hard pixels, ready for Pixel Upscale, Outline, Palette Lock and the Output. Wire a sheet at full size: the cell sizes are measured in sheet pixels.

## Settings

- **Sheet file**: Used when no picture is wired to Sheet. With several files each batch item uses its own sheet. Your own files: drop them on the node or choose them here.
- **Slice by**: Choices: Grid; Gaps between sprites; Metadata JSON. Starts as Grid.
- **Grid given as**: Choices: Columns and rows; Cell size. Starts as Columns and rows.
- **Columns**: Starts at 4. Goes from 1 to 256, whole numbers only.
- **Rows**: Starts at 1. Goes from 1 to 256, whole numbers only.
- **Cell width** _(advanced)_: Sheet pixels. Starts at 32. Goes from 1 to 8192, whole numbers only.
- **Cell height** _(advanced)_: Sheet pixels. Starts at 32. Goes from 1 to 8192, whole numbers only.
- **Margin** _(advanced)_: Space around the whole grid, sheet pixels. Starts at 0. Goes from 0 to 512, whole numbers only.
- **Spacing** _(advanced)_: Space between cells, sheet pixels. Starts at 0. Goes from 0 to 512, whole numbers only.
- **Alpha cutoff** _(advanced)_: Pixels with alpha at or below this count as empty. Starts at 0. Goes from 0 to 0.99.
- **Join gap** _(advanced)_: Pieces separated by at most this many empty pixels are one sprite. Starts at 0. Goes from 0 to 64, whole numbers only.
- **Minimum size** _(advanced)_: Smaller specks are ignored. Starts at 2. Goes from 1 to 512, whole numbers only.
- **Padding** _(advanced)_: Extra pixels kept around every detected sprite. Starts at 0. Goes from 0 to 32, whole numbers only.
- **Metadata JSON** _(advanced)_: Paste the JSON written next to the sheet: Aseprite (array or hash), TexturePacker (hash or array) or this app's generic format. Rotated frames are not supported. Text.
- **Play as**: Batch items: batch item N shows cell N, so the whole graph runs once per sprite and an Output writes one file each or re-packs one sheet. The node sets the batch size itself: the cells of the grid (columns x rows) or of the metadata, times the number of sheet files. Choices: Animation over time; Batch items. Starts as Animation over time.
- **Items per sheet** _(advanced)_: Only for Cell size grids and Gaps between sprites: how many cells to hand out (the Count output shows how many were found). 0 = unknown, the batch size then comes from the file lists. Starts at 0. At least 0.
- **Animation** _(advanced)_: Name of an animation from the metadata (Aseprite tag). Empty = all frames. Text.
- **Frames**: Which frames, counted from 0: "2-7" or "0,1,4-6". Empty = all. Text.
- **Order** _(advanced)_: Choices: Rows first; Columns first; Custom list. Starts as Rows first.
- **Frame list** _(advanced)_: Sheet frame numbers in play order, repeats allowed: 0,1,2,1. Text, starting as "0,1,2,1".
- **Timing** _(advanced)_: Choices: Frame rate; Durations from metadata. Starts as Frame rate.
- **Frame rate**: Cells per second (also the fallback for frames without a duration). Starts at 12 Hz. Goes from 0.1 to 240.
- **Ping-pong**: Play forward then back, without repeating the end frames. A switch, off to start with.
- **Loop**: Off: the last cell stays. A switch, on to start with.
- **Hold last** _(advanced)_: Extra seconds on the last cell before the loop restarts. Starts at 0 seconds. Goes from 0 to 60.
- **Trim borders**: Cut each cell down to its opaque pixels (a one-time analysis of the sheet). A switch, off to start with.
- **Restore trim** _(advanced)_: Metadata that trimmed the frames: put each back at its original offset and size. A switch, on to start with.
- **Anchor** _(advanced)_: Where a smaller cell sits inside the common cell size (the largest selected cell). Choices: Center; Top left; Top; Top right; Left; Right; Bottom left; Bottom; Bottom right. Starts as Center.

## Wires in

- [Sheet](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Frame](../wires/number.md): A single number.
- [Count](../wires/number.md): A single number.

## Connect next

- [Stop Motion](stop-motion.md)
