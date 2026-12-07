# Gradient

_Generate_

Fills the frame with a blend through your color stops. A stop can also be a picture, so the gradient dissolves from one picture to the next.

## How to use

1. Pick the Type and edit the Color stops (tap a stop to change its color and opacity).
2. To use a picture instead of a color, tap the small + on a stop, then wire a picture into the new Stop picture socket on the node.
3. Blend through changes how one stop turns into the next. Only the first 4 stops can be pictures.
4. A stop with less than full opacity makes the gradient see-through there; a gradient from a color to a clear color works as a mask.

## In more detail

Linear, radial, angular or diamond gradient through any number of color stops. Can scroll or rotate in a perfect loop.

## Settings

- **Type**: Choices: Linear; Radial; Angular; Diamond. Starts as Linear.
- **Color stops**: Stops are spaced evenly from start to end. Each stop has its own opacity; the small + on a stop makes it a picture. A list of colors (3 to start with).
- **Blend through**: How one stop turns into the next. Mix = a plain crossfade. Hue = the color travels around the color wheel. Lightness / Saturation = that one smoothly, the rest switches over in the middle. Grainy dissolve = scattered dots switch over, the same dots every frame. Choices: Mix; Hue (around the color wheel); Lightness; Saturation; Grainy dissolve. Starts as Mix.
- **Angle**: 0 = left to right, 90 = top to bottom. Starts at 90 degrees. Goes from -360 to 360.
- **Center**: Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1). Each goes from -1 to 2.
- **Scale**: 1 = the gradient spans the whole frame. Starts at 1 of the picture size (0 to 1). Goes from 0.05 to 8.
- **Beyond the ends**: Choices: Hold end colors; Repeat; Mirror. Starts as Hold end colors.
- **Animation**: Choices: Still; Scroll; Rotate. Starts as Still.
- **Cycles per loop**: Whole turns / repeats per loop, so it loops exactly. Negative runs backwards. Starts at 1 cycles per loop. Goes from -16 to 16, whole numbers only.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Stop 1 picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Stop 2 picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Stop 3 picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Stop 4 picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Color Cycle](color-cycle.md)
- [Gradient Map](gradient-map.md)
- [Gradient Mask](gradient-mask.md)

## See it working

These templates use it. Open one and press play.

- **Pixel art with dither** (template): A soft gradient turned into chunky pixels and a 16-color dither. Swap the generator for your picture.
- **Matrix Rain** (template): Your picture or clip as green falling text, with bright heads and fading tails. Swap the gradient for your own.
- **VHS look** (template): A test card through tape wobble, color bleed, scanlines and grain. Put your clip in front of the analog node to use it.
