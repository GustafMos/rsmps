# Remove Printed Guide

_Color_

Keep only what you drew on a rotoscope sheet: removes the printed guide picture (non-photo blue, faint or outline) from a scanned frame, using the original frame when you wire it in.

## How to use

1. Wire a picture into Scan.
2. You can also wire a picture into Original frame and a mask into Mask (optional).
3. Change Printed guide, Blue guide and Printed strength in the panel until it looks right. Blue guide: Only used with an Original frame wired in, so the guide is rebuilt in the right color.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Scan** _(needed)_: Wire a picture here.

## In more detail

Keep only what you drew on a rotoscope sheet: removes the printed guide picture (non-photo blue, faint or outline) from a scanned frame, using the original frame when you wire it in, otherwise color or a threshold.

## Settings

- **Printed guide**: Choices: Non-photo blue picture; Faint picture; Outline. Starts as Non-photo blue picture.
- **Blue guide**: Only used with an Original frame wired in, so the guide is rebuilt in the right color. A switch, off to start with.
- **Printed strength**: The "Guide strength" / lightness the sheet was printed with (faint and blue pictures). Starts at 0.3. Goes from 0.05 to 1.
- **Guide threshold**: Darkness below which a mark counts as guide, not drawing. Used when there is no Original frame. Faint and outline add the printed strength. Starts at 0.2. Goes from 0 to 0.9.
- **Edge softness**: Starts at 0.1. Goes from 0.005 to 0.6.
- **Output**: Choices: Drawing on white paper; Drawing only. Starts as Drawing on white paper.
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

- [Scan](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Original frame](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Paper Clean](paper-clean.md)
- [Recolor](recolor.md)
