# Interlace

_Filter_

Gives moving things the comb-like tearing of old interlaced TV video.

## How to use

1. Wire a video or anything that moves into Image.
2. Moving edges get the comb of lines; still parts stay sharp.
3. Make Line thickness bigger to see the lines on a small screen, and Field offset bigger for stronger tearing.
4. Turn up Darken old lines for a scanline look.

## Needs to be wired

- **Image** _(needed)_: Wire a video or anything that moves.

## In more detail

Makes video look like old interlaced TV footage. Every other band of lines shows a slightly earlier moment, so anything that moves gets comb-like tearing on its edges. A still picture stays clean apart from the optional darker lines.

## Settings

- **Line thickness**: Height of each band of lines. 1 is true to real video; bigger is easier to see on a phone. Starts at 2 pixels. Goes from 1 to 16, whole numbers only.
- **Field offset**: How much earlier the in-between lines are. Bigger means wider tearing on movement. Starts at 1. Goes from 1 to 30, whole numbers only.
- **Darken old lines**: Starts at 0.15. Goes from 0 to 1.
- **Line order**: Which set of lines shows the current moment. Choices: Upper field first; Lower field first. Starts as Upper field first.
- **Swap every frame**: Swap which lines are newest on each frame, like a TV showing one half at a time. Animates. A switch, off to start with.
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
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Scanlines](scanlines.md)
- [CRT Display](crt-display.md)
- [Analog Video](analog-video.md)
