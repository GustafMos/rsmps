# Lens Distortion

_Filter_

Bends the picture like a lens does (barrel, fisheye or pincushion), or removes that bend from footage so straight lines are straight again.

## How to use

1. Wire a picture into Image.
2. To match footage: wire the Camera from Track Camera into Camera. A 3D picture then gets the same lens bend as the footage; choose Undistort to straighten the footage instead.
3. Without a Camera, change Look, Mode and Amount until it looks right. Choose Custom to set them yourself.
4. Wire the Image output into the next effect, or into Output.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Camera mode**: Only used when a Camera is wired in: the Look and Amount below are then ignored. Add the bend for a 3D picture that goes over footage; undo it to straighten the footage itself. A camera with no lens bend leaves the picture alone. Choices: Distort; Undistort. Starts as Distort.
- **Look**: Ready-made lenses. Choose Custom to set mode, amount and zoom yourself. Choices: Wide lens; Action camera; Fisheye; Extreme fisheye; Door peephole; Pincushion; Fix: phone wide lens; Fix: action camera; Custom. Starts as Fisheye.
- **Mode**: Distort adds the bend of a lens. Undistort removes it: the same amount undoes what Distort did. Choices: Distort; Undistort. Starts as Distort.
- **Amount**: Above 0: barrel, the bulge of a wide lens; 1 is a full fisheye. Below 0: pincushion. To correct footage, choose Undistort and raise this until straight lines are straight. Starts at 0.5. Goes from -1 to 1.
- **Center**: The middle of the lens. 0.5, 0.5 is the middle of the picture. Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1). Each goes from 0 to 1.
- **Fill the frame**: Zooms in just enough that no empty edge shows. A switch, on to start with.
- **Zoom**: Starts at 1. Goes from 0.25 to 4.
- **Outside**: What shows where the bent picture does not reach. Choices: Transparent; Clamp; Mirror. Starts as Transparent.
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
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Displace](displace-map.md)
- [Turbulent Displace](displace.md)
- [Glass](glass.md)
