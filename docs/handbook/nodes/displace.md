# Noise Displace

_Filter_

Warps the image with a flowing noise field: heat haze, water ripple, wobbly hand-drawn edges. Loops seamlessly when animated.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Amount, Feature size and Detail in the panel until it looks right. Amount: Maximum shift in pixels.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Warps the image with a flowing noise field: heat haze, water ripple, wobbly hand-drawn edges. Loops seamlessly when animated. To warp with a picture instead of noise (a displacement map, refraction through a bump map, footage motion), use Displace by Map.

## Settings

- **Amount**: Maximum shift in pixels. Starts at 12 pixels. Goes from 0 to 200.
- **Feature size**: Starts at 80 pixels. Goes from 2 to 1000.
- **Detail**: Starts at 2. Goes from 1 to 4, whole numbers only.
- **Evolution per loop**: 0 = still warp. Higher = the pattern changes more over one loop. Starts at 1. Goes from 0 to 16.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Wave Warp](wave-warp.md)
- [Displace by Map](displace-map.md)
- [Liquid Warp](liquid-warp.md)
