# Pixel Sort

_Filter_

The glitch classic: runs ("spans") of pixels are sorted along the row, column or any angle into smooth streaks, or smeared into drips.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Interval mask and a mask into Mask (optional).
3. Change Direction, Tilt the direction and Effect in the panel until it looks right. Tilt the direction: Sort along a tilted line instead. The picture is resampled (nearest) for non-zero angles.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

The glitch classic: runs ("spans") of pixels are sorted along the row, column or any angle into smooth streaks, or smeared into drips. Spans can come from a brightness window, edges, random lengths or a mask. Sorting is exact however long the span is.

## Settings

- **Direction**: Choices: Rows; Columns. Starts as Rows.
- **Tilt the direction**: Sort along a tilted line instead. The picture is resampled (nearest) for non-zero angles. Starts at 0 degrees. Goes from -90 to 90.
- **Effect**: Choices: Sort the pixels; Smear forward; Smear backward. Starts as Sort the pixels.
- **Spans from**: Choices: Threshold; Edges; Random lengths; The span mask input. Starts as Threshold.
- **Window from**: Brightness at which the sorting window starts. Starts at 0.25. Goes from 0 to 1.
- **Window to**: Brightness at which the sorting window ends. Starts at 0.85. Goes from 0 to 1.
- **Invert window** _(advanced)_: Sort everything outside the window instead. A switch, off to start with.
- **Edge threshold** _(advanced)_: Edge strength that splits a span. Starts at 0.18. Goes from 0.01 to 1.
- **Span length** _(advanced)_: Average length of a span. Starts at 120 pixels. Goes from 2 to 2000.
- **Seed** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Sort by**: Choices: Brightness; Hue; Saturation; Red; Green; Blue. Starts as Brightness.
- **Reverse order**: A switch, off to start with.
- **Sweep window** _(advanced)_: How many times the brightness window slides up and down, per loop or per second. 0 = still. Starts at 0 cycles per loop, or per second (the unit button). Goes from 0 to 8, whole numbers only.
- **Sweep distance** _(advanced)_: Starts at 0.3. Goes from 0 to 0.6.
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
- [Interval mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Datamosh](datamosh.md)
- [Codec Datamosh](datamosh-real.md)
- [Directional Blur](directional-blur.md)
