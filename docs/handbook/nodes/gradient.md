# Gradient

_Generate_

Fills the frame with a blend through your color stops. A stop can also be a picture, so the gradient dissolves from one picture to the next.

## How to use

1. Pick the Type. Each color stop is a row on the node: tap its swatch to change the color and opacity, or tap + add color for another stop.
2. To use a picture (or a color from another node) for a stop, drag a wire onto the dot at the left of that stop's row. The row then shows where it comes from; tap its x in the Inspector to go back to the plain color.
3. Blend through changes how one stop turns into the next. Up to 32 stops can be pictures. Under Advanced, Picture fit says what a picture of another shape does: stretch, fill the frame, or fit inside with see-through borders.
4. A stop with less than full opacity makes the gradient see-through there; a gradient from a color to a clear color works as a mask.

## In more detail

Linear, radial, angular or diamond gradient through any number of color stops. Can scroll or rotate in a perfect loop.

## Settings

- **Type**: Choices: Linear; Radial; Angular; Diamond. Starts as Linear.
- **Color stops**: Stops are spaced evenly from start to end. Each stop has its own opacity. Wire a picture into the dot on a stop's row to use it instead of the color (up to 32 stops). A list of colors (3 to start with).
- **Blend through**: How one stop turns into the next. Mix = a plain crossfade. Hue = the color travels around the color wheel. Lightness / Saturation = that one smoothly, the rest switches over in the middle. Grainy dissolve = scattered dots switch over, the same dots every frame. Choices: Mix; Hue, around the wheel; Lightness; Saturation; Grainy dissolve. Starts as Mix.
- **Picture fit** _(advanced)_: What a picture stop does when its shape differs from the frame. Stretch = bent to match. Fill = keeps its shape, covers the frame, the overflow is cut off. Fit inside = keeps its shape and shows all of it; the strips it does not reach are see-through (not the stop color). Choices: Stretch; Fill, crop the rest; Fit inside, clear edges. Starts as Stretch.
- **Angle**: 0 = left to right, 90 = top to bottom. Starts at 90 degrees. Goes from -360 to 360.
- **Center**: Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1). Each goes from -1 to 2.
- **Scale**: 1 = the gradient spans the whole frame. Starts at 1 of the picture size (0 to 1). Goes from 0.05 to 8.
- **Beyond the ends**: Choices: Hold end colors; Repeat; Mirror. Starts as Hold end colors.
- **Animation**: Choices: Still; Scroll; Rotate. Starts as Still.
- **Cycles per loop**: Whole turns / repeats per loop, so it loops exactly. Negative runs backwards. Starts at 1 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Color rows](../wires/image.md) _(optional)_: A picture or a color wired into the dot on a color row replaces that color (up to 32 rows).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Color Cycle](color-cycle.md)
- [Gradient Map](gradient-map.md)
- [Gradient Mask](gradient-mask.md)

## See it working

These templates use it. Open one and press play.

- **Pixel art with dither** (template): A soft gradient turned into chunky pixels and a 16-color dither. Swap the generator for your picture.
- **Pixel art on a CRT** (template): Your pixel art or clip, cleaned and shown on a curved arcade monitor.
- **Every thing its own look** (template): Colorful shapes drift across a dark picture and every one gets its own effect and a name tag, even as it moves. Swap the shapes for a camera or video to do it to real things.
