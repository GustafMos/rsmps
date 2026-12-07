# Blur

_Filter_

Gaussian blur. The radius scales with the media, so batches of different resolutions match.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Radius and Mix in the panel until it looks right.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Radius**: Starts at 8 pixels. Goes from 0 to 400.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Lens Blur](lens-blur.md)
- [Directional Blur](directional-blur.md)

## See it working

These templates use it. Open one and press play.

- **Glow Blobs** (template): Your clip melted into soft bright cyan shapes on near-black, with a strong blue glow, fine scan lines and a thin frame. Change Blob size to taste.
- **Neon color cycle** (template): Your clip repainted in flowing neon bands of green, pink, violet and orange, with a soft glow and grain. Change Colors on the Color Cycle node.
