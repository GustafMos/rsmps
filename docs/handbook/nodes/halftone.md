# Halftone

_Stylize_

Print-style dots whose size follows the image brightness: single ink, or cyan/magenta/yellow/black like a color press.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Inks, Dot spacing and Screen angle in the panel until it looks right.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Inks**: Choices: One ink; CMYK. Starts as One ink.
- **Dot spacing**: Distance between dots. Wire Pixelate's Pixel size in, or pick it under Same pixel size as..., to line effects up (this also turns on On the pixel grid). Starts at 8 pixels. Goes from 2 to 80.
- **Screen angle**: Starts at 45 degrees. Goes from 0 to 90.
- **Contrast**: Starts at 1. Goes from 0.2 to 3.
- **Ink color**: A color, starting at #0d0d14.
- **Paper color**: A color, starting at #fffaed.
- **On the pixel grid**: On: the dots sit in square cells counted from the top left corner, edge to edge with Pixelate at the same size (the screen angle is not used). Off: the angled screen, as before. A switch, off to start with.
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

- [Dot Screen](dot-screen.md)
- [Shape Dither](shape-dither.md)
- [Screen Frame](screen-frame.md)

## See it working

These templates use it. Open one and press play.

- **Halftone poster** (template): Newsprint dots in cyan, magenta, yellow and black from a smooth gradient.
