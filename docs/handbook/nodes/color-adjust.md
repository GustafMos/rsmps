# Color Adjust

_Color_

Quick tweaks in one node: exposure, contrast, brightness, saturation, gamma, hue, temperature and tint, applied to the stored (display) values.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Exposure, Contrast and Brightness in the panel until it looks right.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Quick tweaks in one node: exposure, contrast, brightness, saturation, gamma, hue, temperature and tint, applied to the stored (display) values. For grading that behaves like the tools of a grading app use White Balance, Saturation / Vibrance, Lift Gamma Gain, Curves, Exposure, Color Space and LUT.

## Settings

- **Exposure**: Starts at 0. Goes from -4 to 4.
- **Contrast**: Starts at 1. Goes from 0 to 3.
- **Brightness**: Starts at 0. Goes from -1 to 1.
- **Saturation**: Starts at 1. Goes from 0 to 3.
- **Gamma**: Starts at 1. Goes from 0.1 to 4.
- **Hue shift**: Starts at 0 degrees. Goes from -180 to 180.
- **Temperature**: Starts at 0. Goes from -1 to 1.
- **Tint**: Starts at 0. Goes from -1 to 1.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Curves](curves.md)
- [White Balance](white-balance.md)
- [Color Space](color-space.md)

## See it working

These templates use it. Open one and press play.

- **Scan line relief** (template): Turns scanned lines into lit, raised relief.
