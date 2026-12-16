# Paper Clean

_Color_

Cleans up a photo or scan of a drawing on paper: evens out shadows and uneven light, turns the paper white, removes color casts and faint printed guides, and can output just the ink on.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Paper estimate, Remove color cast and Black point in the panel until it looks right. Paper estimate: Larger than the thickest drawn shape. Smaller follows shadows more closely, but eats big filled areas.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Cleans up a photo or scan of a drawing on paper: evens out shadows and uneven light, turns the paper white, removes color casts and faint printed guides, and can output just the ink on a transparent background.

## Settings

- **Paper estimate**: Larger than the thickest drawn shape. Smaller follows shadows more closely, but eats big filled areas. Starts at 40 pixels. Goes from 4 to 600.
- **Remove color cast**: 1 = paper becomes neutral white, 0 = keep its tint. Starts at 1. Goes from 0 to 1.
- **Black point**: Starts at 0.04. Goes from 0 to 0.5.
- **White point**: Anything this bright or brighter becomes pure white, which wipes out paper noise. Starts at 0.9. Goes from 0.5 to 1.
- **Midtones**: Starts at 1. Goes from 0.3 to 3.
- **Fade faint guides**: Marks lighter than this (after cleaning) are erased: pale printed guide lines and grid. Starts at 0. Goes from 0 to 0.5.
- **Output**: Choices: On white paper; Ink only. Starts as On white paper.
- **Ink threshold**: Starts at 0.12. Goes from 0 to 0.9.
- **Ink edge softness**: Starts at 0.12. Goes from 0.005 to 0.6.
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

- [Remove Printed Guide](remove-guide.md)
- [White Balance](white-balance.md)
- [Color Correct](color-adjust.md)

## See it working

These templates use it. Open one and press play.

- **Scanned drawing cleanup** (template): Photos or scans of pencil drawings: remove the paper, keep the line.
