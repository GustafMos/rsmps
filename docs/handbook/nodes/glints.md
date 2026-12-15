# Star Glow

_Filter_

Star-shaped rays of light from the brightest points, like a star filter on a lens: sparkles on water, lamps, chrome and jewellery.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Threshold, Softness and Rays in the panel until it looks right. Threshold: Only points brighter than this get rays.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Threshold**: Only points brighter than this get rays. Starts at 0.8. Goes from 0 to 1.
- **Softness**: Starts at 0.1. Goes from 0 to 1.
- **Rays**: 2 is one streak (the anamorphic look), 4 a cross, 6 and 8 a star. Starts at 4. Goes from 2 to 16, whole numbers only.
- **Length**: Starts at 80 pixels. Goes from 2 to 600.
- **Angle**: Starts at 30 degrees. Goes from -180 to 180.
- **Intensity**: Starts at 1. Goes from 0 to 8.
- **Ray color**: A color, starting at #ffffff.
- **Rays only**: Shows the rays without the picture, to blend them yourself. A switch, off to start with.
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

- [Bloom](bloom.md)
- [Directional Blur](directional-blur.md)
- [Feedback Warp](feedback-trail.md)
