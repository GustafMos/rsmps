# Line Art

_Filter_

Turns a cleaned drawing into crisp, solid line art.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Local window, Sensitivity and Dilate / erode in the panel until it looks right. Local window: Bigger than the thickest line. The paper brightness is measured over this window.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Turns a cleaned drawing into crisp, solid line art. Lines are found against the local paper brightness (so uneven light does not matter), can be made thicker or thinner, smoothed to remove jagged edges and recolored. Filled color areas can be kept.

## Settings

- **Local window**: Bigger than the thickest line. The paper brightness is measured over this window. Starts at 24 pixels. Goes from 2 to 300.
- **Sensitivity**: Higher picks up fainter pencil. Starts at 0.45. Goes from 0 to 1.
- **Dilate / erode**: Positive grows the strokes, negative shrinks them. Starts at 0 pixels. Goes from -8 to 12.
- **Anti-alias**: Starts at 1 pixels. Goes from 0 to 12.
- **Line color**: A color, starting at #0d0d14.
- **Fills**: Choices: Lines only; Keep colored fills. Starts as Lines only.
- **Fill threshold**: A color counts as fill above this. Starts at 0.18. Goes from 0.02 to 0.8.
- **Paper color**: Set alpha to 0 for transparent paper. A color, starting at #ffffff.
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
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Edge Detect](edge-detect.md)
- [Despeckle](despeckle.md)
- [Line Displacement](line-modulation.md)

## See it working

These templates use it. Open one and press play.

- **Scanned drawing cleanup** (template): Photos or scans of pencil drawings: remove the paper, keep the line.
