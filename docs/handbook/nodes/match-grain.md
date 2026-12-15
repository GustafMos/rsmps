# Match Grain

_Stylize_

Measures the grain of your footage and adds the same grain to a clean picture, so a 3D object sits in the shot instead of on top of it.

## How to use

1. Wire the picture that needs grain (for example the 3D Scene) into Picture.
2. Wire the footage into Footage to match. Without it you get plain film grain.
3. Amount 1 is the same strength as the footage. Raise or lower it, or change Size.
4. Put it after your 3D is composited over the footage to grain both alike, or before to grain only the 3D.

## Needs to be wired

- **Picture** _(needed)_: Wire the picture that needs grain here.

## In more detail

Puts the grain of your footage onto a clean picture, such as a rendered 3D object, so it does not look pasted on.

## Settings

- **Amount**: 1 = as strong as the grain in the footage. Without footage wired, 1 is a light film grain. Starts at 1. Goes from 0 to 3.
- **Size**: 1 = the same grain size as the footage (about 1.5 pixels without footage). Starts at 1. Goes from 0.25 to 4.
- **Only on the 3D**: On: grain only where the picture is drawn. Off: grain over the empty parts too. A switch, on to start with.
- **Animated**: The grain changes every frame, like real footage. It repeats exactly at the end of the loop. A switch, on to start with.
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

- [Picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Footage to match](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Film Grain](grain.md)
- [Lens Distortion](lens-distortion.md)
- [Camera Tracker](track-camera.md)
