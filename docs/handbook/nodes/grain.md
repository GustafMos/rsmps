# Film Grain

_Stylize_

Adds film grain. The grain changes every frame but repeats exactly at the end of the loop.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Amount, Grain size and Monochrome in the panel until it looks right.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Amount**: Starts at 0.25. Goes from 0 to 1.
- **Grain size**: Starts at 1.5 pixels. Goes from 0.5 to 20.
- **Monochrome**: A switch, on to start with.
- **Animated**: A switch, on to start with.
- **Change every N**: Starts at 1. Goes from 1 to 12, whole numbers only.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.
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

- [Film Gauge](film-gauge.md)
- [Light Leak](light-leak.md)
- [Texture Overlay](paper-texture.md)

## See it working

These templates use it. Open one and press play.

- **Chrome letters** (template): A word in liquid chrome balloons that sway and mirror colour panels, with a soft glow and film grain. Type your word and wire your own pictures into Reflections.
- **VHS look** (template): A test card through tape wobble, color bleed, scanlines and grain. Put your clip in front of the analog node to use it.
- **Poster in layers** (template): A sunset poster in one layer stack: sky gradient, sun shape, drawn hills and birds, a title and grain on top. Open layers on Poster to hide, move or swap them.
