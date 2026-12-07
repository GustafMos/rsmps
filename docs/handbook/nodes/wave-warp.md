# Wave Warp

_Filter_

Bends the picture with sine waves (rows slide sideways, columns slide up and down), a flowing noise warp and optional tear lines.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Rows slide by, Wavelength and Wave drift in the panel until it looks right. Rows slide by: Each row is moved sideways by a sine of its height.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Bends the picture with sine waves (rows slide sideways, columns slide up and down), a flowing noise warp and optional tear lines. Waves are still until you give them whole cycles per loop, so the result loops exactly.

## Settings

- **Rows slide by**: Each row is moved sideways by a sine of its height. Starts at 12 pixels. Goes from 0 to 300.
- **Wavelength**: Starts at 160 pixels. Goes from 4 to 4000.
- **Wave drift**: 0 = the wave stands still. Starts at 0 cycles per loop. Goes from -16 to 16, whole numbers only.
- **Columns slide by**: Starts at 0 pixels. Goes from 0 to 300.
- **Wavelength**: Starts at 160 pixels. Goes from 4 to 4000.
- **Wave drift**: Waves per loop. Starts at 0 cycles per loop. Goes from -16 to 16, whole numbers only.
- **Noise warp**: Starts at 0 pixels. Goes from 0 to 300.
- **Feature size**: Starts at 120 pixels. Goes from 4 to 2000.
- **Evolution per loop** _(advanced)_: 0 = frozen warp. Starts at 0. Goes from 0 to 16.
- **Tear lines**: Thin bands that slip sideways. Starts at 0. Goes from 0 to 64, whole numbers only.
- **Tear distance** _(advanced)_: Starts at 40 pixels. Goes from 0 to 600.
- **Tear height** _(advanced)_: Starts at 10 pixels. Goes from 1 to 200.
- **Seed** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Outside**: What happens outside the picture. Choices: Repeat the edge pixels; Wrap around; Mirror. Starts as Mirror.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Noise Displace](displace.md)
- [Displace by Map](displace-map.md)
- [Digital Glitch](glitch.md)
