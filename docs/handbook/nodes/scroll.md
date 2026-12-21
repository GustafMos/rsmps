# Scroll

_Transform_

Slide the image sideways or up and down and wrap it around: the classic seamless scrolling background. Loops by construction.

## How to use

1. Wire a picture into Image.
2. Change Scroll X, Scroll Y and Static offset in the panel until it looks right. Scroll X: Whole image widths traveled each loop. Positive moves right, negative left, 0 = still.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Scroll X**: Whole image widths traveled each loop. Positive moves right, negative left, 0 = still. Starts at 1 cycles per loop. Goes from -32 to 32, whole numbers only.
- **Scroll Y**: Whole image heights traveled each loop. Positive moves down, negative up. Starts at 0 cycles per loop. Goes from -32 to 32, whole numbers only.
- **Static offset**: Starting position as a fraction of the image size. Two numbers, starting at 0 and 0 of the picture size (0 to 1). Each goes from -1 to 1.
- **Filter**: Choices: Smooth; Sharp. Starts as Smooth.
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

- [Array](array.md)
- [Transform](transform.md)

## See it working

These templates use it. Open one and press play.

- **Retro green plasma** (template): Scrolling noise in the four greens of a handheld, with scanlines. Loops exactly.
- **Every thing its own look** (template): Colorful shapes drift across a dark picture and every one gets its own effect and a name tag, even as it moves. Swap the shapes for a camera or video to do it to real things.
- **Tape Decay Loop** (template): A moving picture copied again and again, then played on a worn analog tape with wrong colors. Loops exactly. Swap in your own video.
