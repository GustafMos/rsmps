# Light Shafts

_Filter_

Adds shafts of light from a chosen point across the picture.

## How to use

1. Wire a picture into Image. Shafts fall from the top right.
2. Move Light position to your sun or moon.
3. Drag Amount and Length until it feels right.

## Needs to be wired

- **Image** _(needed)_: Wire the picture the light falls on.

## In more detail

Thin shafts of light falling from a sun or moon across the picture, gathered in a few places. Drifting smoke breaks them up and they pass more where the picture is bright towards the light.

## Settings

- **Light position**: From the left, from the top. It may lie outside the picture. Two numbers, starting at 0.74 and 0.16. Each goes from -0.5 to 1.5.
- **Amount**: Starts at 0.34. Goes from 0 to 1.5.
- **Length**: Part of the picture height. Starts at 1.7. Goes from 0.2 to 3.
- **Color**: A color, starting at #fff2e6.
- **Picture color**: 0 = the set colour, 1 = the colour of the picture toward the light. Starts at 0. Goes from 0 to 1.
- **Smoke**: How much drifting smoke breaks the shafts. 0 = clean beams. Starts at 0.7. Goes from 0 to 1.
- **Shimmer**: How often the shafts breathe in one loop. 0 = still. Starts at 1 cycles per loop, or per second (the unit button). Goes from 0 to 8, whole numbers only.
- **Vignette** _(advanced)_: Darker corners, in the same pass as the light: cheaper than a second node on a web page. Starts at 0. Goes from 0 to 1.
- **Grain** _(advanced)_: Fine film noise, in the same pass as the light. Starts at 0. Goes from 0 to 0.3.
- **Soft sheets** _(advanced)_: Broad soft sheets of light instead of thin beams. A switch, off to start with.
- **Seed** _(advanced)_: Starts at 1. Goes from 0 to 999, whole numbers only.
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
- [Glow](glow.md)
- [Cloud Tunnel](cloud-tunnel.md)

## See it working

These templates use it. Open one and press play.

- **Fall through pictures** (template): Scroll down and fall through your pictures: cloud gathers, each turns sharp, and you fly through it into the next.
- **Live portfolio page** (template): A whole portfolio website you fall through: your name, your projects over the moving pictures, a page for each, a drifting index and an About page. Press Export website.
