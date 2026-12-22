# Slit Scan

_Filter_

Each row (or column, or ring) of the picture shows a different moment in time: the top is now, the bottom is the past. Or let a brightness map choose the delay for every pixel.

## How to use

1. Wire a picture into Image.
2. You can also wire a picture into Time map and a mask into Mask (optional).
3. Change Delay grows along, Delay range and Time slices in the panel until it looks right. Delay grows along: Ignored while a time map is wired.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Each row (or column, or ring) of the picture shows a different moment in time: the top is now, the bottom is the past. Or let a brightness map choose the delay for every pixel. Moving things stretch into waves and smears.

## Settings

- **Delay grows along**: Ignored while a time map is wired. Choices: Rows; Columns; Rings. Starts as Rows.
- **Delay range**: How far into the past the far end looks. Starts at 24. Goes from 1 to 600, whole numbers only.
- **Time slices**: Number of distinct moments used. Cost: one input pull per distinct frame (none when the input is a still) and one GPU pass per 8 slices. Starts at 8. Goes from 2 to 64, whole numbers only.
- **Smooth slices**: 0 = hard bands, 1 = blended. Starts at 0.8. Goes from 0 to 1.
- **Start offset**: Shifts every delay. Negative = the near end already looks into the past. Starts at 0. Goes from -300 to 300, whole numbers only.
- **Reverse**: A switch, off to start with.
- **Live delay** _(advanced)_: On a live source: By pictures counts drawn pictures, so the delay grows when the computer is slow. By the clock keeps the delay the same in seconds and gets choppier instead. Choices: By pictures; By the clock. Starts as By pictures.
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
- [Time map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [RGB Delay](rgb-delay.md)
- [Depth Scan](depth-scan.md)
- [Datamosh](datamosh.md)
