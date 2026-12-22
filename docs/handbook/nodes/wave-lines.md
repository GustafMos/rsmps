# Wave Lines

_Filter_

Redraws the picture as wavy lines whose ripples speed up and grow where the picture is bright.

## How to use

1. Add the node. It already shows lines over a built-in test picture.
2. Wire your own picture into Image to see it drawn in lines.
3. Pick a Shape (straight lines, vertical, rings or a spiral) and raise Wiggle for busier ripples in the bright parts.
4. Set Lines for finer or coarser drawing, then wire Image out into Output or the next effect.

## In more detail

Redraws the picture as wavy lines. Where the picture is bright the waves get faster and taller, where it is dark they slow down and flatten, so the picture appears as a pattern of ripples. Works with nothing wired: it shows a soft test picture so you can see the look at once.

## Settings

- **Lines**: How many lines (for the spiral: how many turns). Starts at 40. Goes from 2 to 400, whole numbers only.
- **Shape**: Choices: Straight across; Straight down; Rings; Spiral. Starts as Straight across.
- **Wiggle**: How much brightness speeds the waves up. 0 = every line waves at the same slow pace. Starts at 0.5. Goes from 0 to 1.
- **Line width**: Starts at 2.5 pixels. Goes from 0.5 to 40.
- **Line color**: A color, starting at #f5f2e6.
- **Background**: Set alpha to 0 for a transparent background. A color, starting at #000000.
- **Glow**: Starts at 0.3. Goes from 0 to 3.
- **Drift** _(advanced)_: Waves the ripples travel along the lines, per loop (whole) or per second. 0 = still. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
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

- [Image](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Line Displacement](line-modulation.md)
- [Contour Lines](contour-lines.md)
- [Halftone](halftone.md)

## See it working

These templates use it. Open one and press play.

- **Oscilloscope Portrait** (template): A face drawn as glowing green wavy lines on a phosphor screen: bright parts wiggle more. Swap the made face for your own portrait.
