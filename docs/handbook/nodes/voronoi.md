# Voronoi

_Generate_

Cellular texture: colored cells, crackle lines or a distance field. Cell centers can drift in a perfect loop.

## How to use

1. It already works on its own. To feed it, wire a picture into Size from.
2. In Colored cells, a cell color can be a picture: drag a wire onto the dot at the left of that color's row, and the cells become windows onto the picture. Up to 32 colors can be pictures.
3. Change Look, Cell size and Irregularity in the panel until it looks right. Irregularity: 0 = regular grid, 1 = fully random.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Settings

- **Look**: Choices: Colored cells; Crackle lines; Distance glow. Starts as Colored cells.
- **Cell size**: Starts at 120 pixels. Goes from 4 to 2000.
- **Irregularity**: 0 = regular grid, 1 = fully random. Starts at 1. Goes from 0 to 1.
- **Cell colors**: Each cell takes one of these. Wire a picture into the dot on a color's row to use it instead (up to 32). A list of colors (4 to start with).
- **Blend through**: How one stop turns into the next. Mix = a plain crossfade. Hue = the color travels around the color wheel. Lightness / Saturation = that one smoothly, the rest switches over in the middle. Grainy dissolve = scattered dots switch over, the same dots every frame. Choices: Mix; Hue, around the wheel; Lightness; Saturation; Grainy dissolve. Starts as Mix.
- **Picture fit** _(advanced)_: What a picture stop does when its shape differs from the frame. Stretch = bent to match. Fill = keeps its shape, covers the frame, the overflow is cut off. Fit inside = keeps its shape and shows all of it; the strips it does not reach are see-through (not the stop color). Choices: Stretch; Fill, crop the rest; Fit inside, clear edges. Starts as Stretch.
- **Cell color**: A color, starting at #f5f0e0.
- **Line color**: A color, starting at #141424.
- **Line width**: Starts at 3 pixels. Goes from 0 to 200.
- **Motion**: How far each cell center wanders. 0 = still. Starts at 0.4. Goes from 0 to 1.
- **Speed**: Laps per loop (whole, so it repeats exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from 0 to 16, whole numbers only.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Color rows](../wires/image.md) _(optional)_: A picture or a color wired into the dot on a color row replaces that color (up to 32 rows).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Mandelbulb](mandelbulb.md)
- [Noise](noise.md)
- [Pattern](pattern.md)

## See it working

These templates use it. Open one and press play.

- **Replace a screen** (template): A picture sticks to a surface in a handheld clip. Swap the clip for your video, put the Planar Track corners on the screen and press Track.
- **Paint out a passer-by** (template): Something crosses a wall and Paint Out removes it, using what other frames show there. Click the Before node to see it with the ball. Swap in your video and a mask that moves with the thing.
- **Logo fall with Infinite Zoom** (template): A letter that keeps falling into its own hole. Type another letter, or put a logo with a hole in it in place of the text.
