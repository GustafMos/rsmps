# CRT Basic

_Stylize_

Old tube-television look in one node: curved screen, scanlines, RGB phosphor mask, glow and edge falloff.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Screen curvature, Scanlines and RGB phosphor mask in the panel until it looks right.
4. Press play to see the tube move (Movement), and wire Image into Output to keep the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Screen curvature**: Starts at 0.25. Goes from 0 to 1.
- **Scanlines**: Starts at 0.4. Goes from 0 to 1.
- **RGB phosphor mask**: Starts at 0.3. Goes from 0 to 1.
- **Glow**: Starts at 0.35. Goes from 0 to 1.
- **Line size**: Height of one scanline; the phosphor stripes use the same size. Starts at 3 pixels. Goes from 1.5 to 24.
- **Movement**: Life in the tube: a rolling refresh, flicker and unsteady lines. 0 = a still screen. Starts at 0.5. Goes from 0 to 1.
- **Refresh roll**: A soft bright band running down the screen. 0 = off; the shake and flicker stay. Starts at 0.2. Goes from 0 to 1.
- **Line jitter**: How much the lines shake. Above about 0.6 the set starts to misbehave: glitches come and go. Starts at 0.5. Goes from 0 to 1.
- **Black outside**: A switch, on to start with.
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

- [CRT Display](crt-display.md)
- [Scanlines](scanlines.md)
- [Analog Video](analog-video.md)
