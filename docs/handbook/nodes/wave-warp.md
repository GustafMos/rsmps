# Wave Warp

_Filter_

Bends the picture with sine waves (rows slide sideways, columns slide up and down), a flowing noise warp and optional tear lines.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change H amplitude, Wavelength and Wave drift in the panel until it looks right. H amplitude: Each row is moved sideways by a sine of its height.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Bends the picture with sine waves (rows slide sideways, columns slide up and down), a flowing noise warp and optional tear lines. Waves are still until you give them whole cycles per loop, so the result loops exactly.

## Settings

- **H amplitude**: Each row is moved sideways by a sine of its height. Starts at 12 pixels. Goes from 0 to 300.
- **Wavelength**: Starts at 160 pixels. Goes from 4 to 4000.
- **Wave drift**: 0 = the wave stands still. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **V amplitude**: Starts at 0 pixels. Goes from 0 to 300.
- **Wavelength**: Starts at 160 pixels. Goes from 4 to 4000.
- **Wave drift**: Waves per loop or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Noise warp**: Starts at 0 pixels. Goes from 0 to 300.
- **Feature size**: Starts at 120 pixels. Goes from 4 to 2000.
- **Evolution per loop** _(advanced)_: 0 = frozen warp. Starts at 0. Goes from 0 to 16.
- **Tear lines**: Thin bands that slip sideways. Starts at 0. Goes from 0 to 64, whole numbers only.
- **Tear distance** _(advanced)_: Starts at 40 pixels. Goes from 0 to 600.
- **Tear height** _(advanced)_: Starts at 10 pixels. Goes from 1 to 200.
- **Seed** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Edge mode**: What happens outside the picture. Choices: Clamp; Tile; Mirror. Starts as Mirror.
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

- [Turbulent Displace](displace.md)
- [Displace](displace-map.md)
- [Digital Glitch](glitch.md)
