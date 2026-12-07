# Lens Blur

_Filter_

Out-of-focus blur with a real camera look: the blur is a disc or polygon (bokeh), bright lights bloom into visible discs, and an optional depth map keeps the in-focus band sharp.

## How to use

1. Wire a picture into Image.
2. You can also wire a picture into Depth and a mask into Mask (optional).
3. Change Blur size, Aperture shape and Blade rotation in the panel until it looks right. Blur size: Radius of the out-of-focus disc.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Blur size**: Radius of the out-of-focus disc. Starts at 14 pixels. Goes from 0 to 300.
- **Aperture shape**: Choices: Circle; Hexagon; Octagon. Starts as Circle.
- **Blade rotation**: Starts at 0 degrees. Goes from -180 to 180.
- **Highlight cutoff**: Areas brighter than this bloom into bokeh discs. Starts at 0.75. Goes from 0 to 1.
- **Highlight boost**: 0 = plain even blur. Starts at 4. Goes from 0 to 12.
- **Quality**: Choices: Draft; Normal; High. Starts as Normal.
- **Focus depth**: Depth value (0..1) that stays sharp. Only used when a depth image is wired. Starts at 0.5. Goes from 0 to 1.
- **In-focus range**: Depth band around the focus that stays fully sharp. Starts at 0.1. Goes from 0 to 0.95.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Depth](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Blur](blur.md)
- [Directional Blur](directional-blur.md)
- [Displace by Map](displace-map.md)

## See it working

These templates use it. Open one and press play.

- **Donut with sprinkles** (template): A lumpy dough ring with pink icing, sprinkles on top, a plate, soft studio light and a blurred background. Change the colors and counts.
