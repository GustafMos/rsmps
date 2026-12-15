# Threshold

_Color_

Turns the image into two tones depending on brightness, and also outputs the result as a mask. Give a tone a see-through color (lower its alpha) to keep only the other tone.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Threshold, Softness and Dark color in the panel until it looks right. Softness: 0 = hard edge between the two tones.
4. Its outputs are Image and Mask: wire the ones you need into the nodes that use them.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Threshold**: Starts at 0.5. Goes from 0 to 1.
- **Softness**: 0 = hard edge between the two tones. Starts at 0. Goes from 0 to 0.5.
- **Dark color**: A color, starting at #000000.
- **Light color**: A color, starting at #ffffff.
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
- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Film Emulation](film-stock.md)
- [Recolor](recolor.md)
