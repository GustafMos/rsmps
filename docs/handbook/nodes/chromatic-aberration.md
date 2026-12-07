# Chromatic Aberration

_Stylize_

Splits the red and blue channels apart like a cheap lens, either growing toward the edges or along a fixed direction.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Amount, Radial and Direction in the panel until it looks right. Amount: Shift of red and blue (at the frame edge when radial).
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Amount**: Shift of red and blue (at the frame edge when radial). Starts at 4 pixels. Goes from 0 to 100.
- **Radial**: From the center. A switch, on to start with.
- **Direction**: Starts at 0 degrees. Goes from -180 to 180.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Analog Video](analog-video.md)
- [Chroma Smear](chroma-smear.md)
- [Specks / Dropouts](specks.md)

## See it working

These templates use it. Open one and press play.

- **VHS look** (template): A test card through tape wobble, color bleed, scanlines and grain. Put your clip in front of the analog node to use it.
- **Trippy Kart** (template): A neon kart race: drive the twisty road, grab the rainbow gems and finish 3 laps.
