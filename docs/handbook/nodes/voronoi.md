# Voronoi

_Generate_

Cellular texture: colored cells, crackle lines or a distance field. Cell centers can drift in a perfect loop.

## How to use

1. It already works on its own. To feed it, wire a picture into Size from.
2. Change Look, Cell size and Irregularity in the panel until it looks right. Irregularity: 0 = regular grid, 1 = fully random.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Settings

- **Look**: Choices: Colored cells; Crackle lines; Distance glow. Starts as Colored cells.
- **Cell size**: Starts at 120 pixels. Goes from 4 to 2000.
- **Irregularity**: 0 = regular grid, 1 = fully random. Starts at 1. Goes from 0 to 1.
- **Cell colors**: A list of colors (4 to start with).
- **Cell color**: A color, starting at #f5f0e0.
- **Line color**: A color, starting at #141424.
- **Line width**: Starts at 3 pixels. Goes from 0 to 200.
- **Motion**: How far each cell center wanders. 0 = still. Starts at 0.4. Goes from 0 to 1.
- **Cycles per loop**: Whole laps per loop so it repeats exactly. Starts at 0 cycles per loop. Goes from 0 to 16, whole numbers only.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Mandelbulb](mandelbulb.md)
- [Noise](noise.md)
- [Pattern](pattern.md)

## See it working

These templates use it. Open one and press play.

- **Logo fall with Infinite Zoom** (template): A letter that keeps falling into its own hole. Type another letter, or put a logo with a hole in it in place of the text.
- **Spiral that wobbles with the music** (template): A picture spiraling in and in, with the edge of every copy moving like the sound. Swap the Tone Generator for your sound and the colored cells for your picture.
- **Teal and orange grade** (template): The classic split-tone look on a colorful test field. Move the same nodes in front of your clip.
