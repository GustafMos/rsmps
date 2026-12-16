# Transform

_Transform_

Move, rotate and scale an image around a pivot point. The image keeps its size.

## How to use

1. Wire a picture into Image.
2. Change Move, Rotate and Scale in the panel until it looks right. Move: Fraction of the image size. Positive moves right and down.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Move**: Fraction of the image size. Positive moves right and down. Two numbers, starting at 0 and 0 of the picture size (0 to 1). Each goes from -2 to 2.
- **Rotate**: Degrees, clockwise. Starts at 0 degrees. Goes from -3600 to 3600.
- **Scale**: Starts at 1. Goes from 0.01 to 50.
- **Stretch**: Extra width / height multiplier on top of Scale. Two numbers, starting at 1 and 1. Each goes from 0.01 to 50.
- **Pivot**: Center of rotation and scaling. 0.5, 0.5 is the middle. Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1). Each goes from -1 to 2.
- **Outside the image**: Choices: Transparent; Stretch edge pixels; Repeat; Mirror. Starts as Transparent.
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
- [Scroll](scroll.md)
- [Flip & Rotate 90°](flip.md)

## See it working

These templates use it. Open one and press play.

- **Picture in picture** (template): Your screen or a window fills the picture with your webcam small in the corner, like a streamer. Select Screen Capture and press Choose what to capture. Move the webcam in the Transform node.
