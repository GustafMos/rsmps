# Array

_Transform_

Duplicates a picture: a grid, a line, a ring, or an endless grid that tiles in every direction so scrolling it never shows an edge.

## How to use

1. Wire a picture into Image.
2. Change Mode, Output size and Fit to frame in the panel until it looks right.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Duplicates a picture: a grid, a line, a ring, or an endless grid that tiles in every direction so scrolling it never shows an edge. Each copy can be offset, rotated, scaled, mirrored, faded and recolored by its position in the array. Computed in one pass, so thousands of copies cost the same as a few.

## Settings

- **Mode**: Choices: Grid; Line; Ring; Infinite grid. Starts as Grid.
- **Output size**: Choices: Project canvas; Same as input. Starts as Project canvas.
- **Enlarging** _(advanced)_: Choices: Sharp; Smooth. Starts as Sharp.
- **Fit to frame**: Grid and Infinite: the whole grid (or one period) fills the frame at Size 1. Line and Ring: the first copy starts at about a third of the frame. Off = copies keep the input’s own pixel size × Size. A switch, on to start with.
- **Size**: Size of every copy (multiplies the fitted size). Starts at 1. Goes from 0.01 to 20.
- **Columns**: Infinite grid: the pattern repeats every Columns × Rows copies (color steps, sprite order, time offset). Starts at 3. Goes from 1 to 1000, whole numbers only.
- **Rows**: Starts at 3. Goes from 1 to 1000, whole numbers only.
- **Copies**: Starts at 6. At least 1.
- **Gap**: Space between copies as a percentage of a copy. Negative overlaps them. Two numbers, starting at 10 and 10 percent. Each goes from -90 to 1000.
- **Brick offset** _(advanced)_: Shifts every other row sideways by this fraction of a copy (0.5 = bricks). Starts at 0. Goes from -1 to 1.
- **Mirror alternate** _(advanced)_: Choices: Off; Flip every other column; Flip every other row; Flip both. Starts as Off.
- **Step**: Percentage of a copy’s size, per copy. Two numbers, starting at 50 and 0 percent. Each goes from -1000 to 1000.
- **Center the line** _(advanced)_: A switch, on to start with.
- **Ring radius**: Fraction of the frame’s shorter side. Starts at 0.3 of the picture size (0 to 1). Goes from 0 to 2.
- **Face outward** _(advanced)_: A switch, on to start with.
- **Start angle** _(advanced)_: Clockwise from the top. Starts at 0 degrees. Goes from -360 to 360.
- **Step offset** _(advanced)_: Added for every copy in turn (copy number × this), as a percentage of a copy. Two numbers, starting at 0 and 0 percent. Each goes from -100 to 100.
- **Rotate per copy** _(advanced)_: Starts at 0 degrees. Goes from -360 to 360.
- **Scale per copy** _(advanced)_: Each copy is this many times the size of the one before. Starts at 1. Goes from 0.5 to 2.
- **First copy on top** _(advanced)_: By default later copies are drawn over earlier ones. A switch, off to start with.
- **Move the array** _(advanced)_: Fraction of the frame. Copies beyond the frame edge are real, so moving shows them instead of cutting off. Two numbers, starting at 0 and 0 of the picture size (0 to 1). Each goes from -2 to 2.
- **Scroll X** _(advanced)_: Copies traveled per loop (whole) or per second. Per loop it loops seamlessly in Infinite mode (with color steps, use a multiple of Columns). Starts at 0 cycles per loop, or per second (the unit button). Goes from -32 to 32, whole numbers only.
- **Scroll Y** _(advanced)_: Copies traveled per loop or per second. With a brick offset, an even number per loop loops seamlessly. Starts at 0 cycles per loop, or per second (the unit button). Goes from -32 to 32, whole numbers only.
- **Random position** _(advanced)_: Percentage of a copy. Starts at 0 percent. Goes from 0 to 100.
- **Random rotation** _(advanced)_: Starts at 0 degrees. Goes from 0 to 180.
- **Random size** _(advanced)_: Starts at 0. Goes from 0 to 0.95.
- **Seed** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Hue shift per copy** _(advanced)_: Starts at 0 degrees. Goes from -180 to 180.
- **Copy brightness** _(advanced)_: Added to the brightness multiplier for each copy in turn (negative darkens). Starts at 0. Goes from -0.5 to 0.5.
- **Opacity falloff** _(advanced)_: Each copy is this fraction as opaque as the one before. 1 = no fade. Starts at 1. Goes from 0 to 1.
- **Color gradient** _(advanced)_: Choices: Off; Multiply; Fill. Starts as Off.
- **First copy color** _(advanced)_: A color, starting at #ff4d33.
- **Last copy color** _(advanced)_: A color, starting at #3380ff.
- **Sheet columns** _(advanced)_: The input is a sheet of equal sprites: each copy shows one of them. Starts at 1. Goes from 1 to 64, whole numbers only.
- **Sprite sheet rows** _(advanced)_: Starts at 1. Goes from 1 to 64, whole numbers only.
- **Sprite pick** _(advanced)_: Which sprite each copy shows. Choices: In order; Random. Starts as In order.
- **Time slices** _(advanced)_: 1 = every copy shows the same moment. More: copies cycle through that many different moments of the clip (copy 0 now, copy 1 a little earlier, ...). Costs one extra evaluation of the input per slice, not per copy. Starts at 1. Goes from 1 to 8, whole numbers only.
- **Slice spacing** _(advanced)_: In frames. Starts at 4. Goes from -240 to 240, whole numbers only.
- **Live delay** _(advanced)_: On a live source: By pictures counts drawn pictures, so the delay grows when the computer is slow. By the clock keeps the delay the same in seconds and gets choppier instead. Choices: By pictures; By the clock. Starts as By pictures.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Scatter](scatter.md)
- [Scroll](scroll.md)
- [Transform](transform.md)
