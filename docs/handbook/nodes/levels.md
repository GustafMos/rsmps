# Levels

_Color_

Sets the black point, white point and midtones, and limits the output range.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Input black, Input white and Midtones in the panel until it looks right. Midtones: Above 1 brightens the midtones.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Input black**: Starts at 0. Goes from 0 to 1.
- **Input white**: Starts at 1. Goes from 0 to 1.
- **Midtones**: Above 1 brightens the midtones. Starts at 1. Goes from 0.1 to 4.
- **Output black**: Starts at 0. Goes from 0 to 1.
- **Output white**: Starts at 1. Goes from 0 to 1.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Color Adjust](color-adjust.md)
- [Lift Gamma Gain](color-wheels.md)
- [Curves](curves.md)

## See it working

These templates use it. Open one and press play.

- **Glow Blobs** (template): Your clip melted into soft bright cyan shapes on near-black, with a strong blue glow, fine scan lines and a thin frame. Change Blob size to taste.
- **Teal and orange grade** (template): The classic split-tone look on a colorful test field. Move the same nodes in front of your clip.
