# Lens Distortion

_Filter_

Bends the picture like a lens does (barrel, fisheye or pincushion), or removes that bend from footage so straight lines are straight again.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Look, Mode and Amount in the panel until it looks right. Look: Ready-made lenses. Choose Custom to set mode, amount and zoom yourself.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Look**: Ready-made lenses. Choose Custom to set mode, amount and zoom yourself. Choices: Wide lens; Action camera; Fisheye; Extreme fisheye; Door peephole; Pincushion; Fix: phone wide lens; Fix: action camera; Custom. Starts as Fisheye.
- **Mode**: Distort adds the bend of a lens. Undistort removes it: the same amount undoes what Distort did. Choices: Distort; Undistort. Starts as Distort.
- **Amount**: Above 0: barrel, the bulge of a wide lens; 1 is a full fisheye. Below 0: pincushion. To correct footage, choose Undistort and raise this until straight lines are straight. Starts at 0.5. Goes from -1 to 1.
- **Center**: The middle of the lens. 0.5, 0.5 is the middle of the picture. Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1). Each goes from 0 to 1.
- **Fill the frame**: Zooms in just enough that no empty edge shows. A switch, on to start with.
- **Zoom**: Starts at 1. Goes from 0.25 to 4.
- **Outside**: What shows where the bent picture does not reach. Choices: Transparent; Repeat the edge; Mirror. Starts as Transparent.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Displace by Map](displace-map.md)
- [Noise Displace](displace.md)
- [Glass](glass.md)
