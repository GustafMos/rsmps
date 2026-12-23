# Flag

_Generate_

Shows a flag on a pole waving in the wind, and prints any picture or video on it. It uses real cloth, so it folds and ripples like fabric.

## How to use

1. Add Flag: a flag waves straight away. There is nothing to wire.
2. Wire a picture or a video into Flag picture to put it on the flag. The flag takes the picture's shape, so nothing is stretched.
3. Turn Wind up or down (0 = still air, the flag hangs down) and set Wind direction to choose which way it blows. Fabric changes how light and floppy the cloth is.
4. Press Put in a 3D Scene to stand the flag next to other 3D models (it adds the scene and wires it for you). On a phone, set Quality to Phone. Every time you play or export, the flag moves the same way. 

## In more detail

A flag on a pole that waves in the wind, as real cloth. It waves the moment you add it. Wire any picture or video into Flag picture to print it on the flag. Give the 3D Model output to a 3D Scene to stand it next to other models.

## Settings

- **Flag picture**: Wire any picture or video to show it on the flag. Without one the flag is this plain colour. A color, starting at #db2b33.
- **Wind**: 0 = still air: the flag hangs down. 10 = a gale. Starts at 4. Goes from 0 to 10.
- **Wind direction**: 0 = the flag streams to the right of its pole. 90 = away from you, -90 = toward you, 180 = to the left. Starts at 0 degrees. Goes from -180 to 180.
- **Gusts**: 0 = steady wind. Higher = the wind swells and drops and the flag ripples more. Starts at 0.4. Goes from 0 to 1.
- **Fabric**: How light and floppy the cloth is. Choices: Silk; Cotton; Canvas; Heavy. Starts as Cotton.
- **Width**: How wide the flag is, in metres. The height follows the picture's shape. Starts at 1.5. Goes from 0.3 to 6.
- **Loop seam** _(advanced)_: What happens when Loop brings you back to the start. Blend: the last moments ease into how the loop begins, so the flag never jumps. Start over: it jumps back to the start. No effect with Loop off. Choices: Blend; Start over. Starts as Blend.
- **Pole**: Show the flagpole. Off: just the cloth. A switch, on to start with.
- **Quality**: Phone is fastest; High looks smoothest. Choices: Phone; Normal; High. Starts as Normal.
- **Move X**: Scene units. Starts at 0. Goes from -20 to 20.
- **Move Y**: Up is positive. Starts at 0. Goes from -20 to 20.
- **Move Z**: Away from the camera is positive. Starts at 0. Goes from -20 to 20.
- **Size**: Starts at 1. Goes from 0.01 to 20.
- **Turn**: Turn the whole flag and pole around. Starts at 0 degrees. Goes from -360 to 360.
- **Light azimuth** _(advanced)_: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Shininess** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Highlight focus** _(advanced)_: Starts at 32. Goes from 2 to 256.
- **Cel shading** _(advanced)_: Posterises the light into a few flat bands. Great for pixel art. A switch, off to start with.
- **Shading bands** _(advanced)_: Starts at 3. Goes from 2 to 8, whole numbers only.
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera with "Match the room's light"), use it instead of the light below. No effect with other cameras. A switch, on to start with.
- **Ground shadow** _(advanced)_: The object casts a shadow on an invisible floor under it. Over a photo or the AR camera it darkens the real floor. A switch, off to start with.
- **Shadow strength** _(advanced)_: 0 = no shadow, 1 = fully black. Starts at 0.6. Goes from 0 to 1.
- **Shadow softness** _(advanced)_: Sharp to very soft edge. Starts at 0.35. Goes from 0 to 1.
- **Ground height** _(advanced)_: 0 puts the floor at the lowest point of the object (in AR: on the surface you placed it on). Positive raises it, negative lowers it. Starts at 0. Goes from -10 to 10.
- **Solver** _(advanced)_: XPBD is the normal cloth: fast, and it moves as soon as you press play. Neural makes finer, more natural folds but is much slower: press Cache simulation and it works the cloth out in the background, then plays it. Until then the XPBD cloth shows. It needs a small download (0.5 MB, once). Neural cloth can still pass through itself for now. Choices: XPBD; Neural. Starts as XPBD.
- **Built-in camera**: Choices: Perspective; Orthographic. Starts as Perspective.
- **Perspective**: Starts at 30 degrees. Goes from 5 to 90.
- **Frame X**: Ignored when a Camera is wired in. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame Y**: Position in the frame (built-in camera only). Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame size**: Fraction of the frame's shorter side. Ignored when a Camera is wired in. Starts at 1.2 of the picture size (0 to 1). Goes from 0.02 to 3.

## Wires in

- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Known limitations

No self-collision: the cloth can pass through itself.

Things that move very fast can pass through the cloth.

The flag is held along its whole pole edge and does not turn round the pole by itself.

## Connect next

- [3D Scene](scene-3d.md)
- [3D Camera](camera.md)
- [3D Object](object-3d.md)

## See it working

These templates use it. Open one and press play.

- **Flag in the wind** (template): A flag on a pole waves in the wind with your picture on it. Swap the gradient and text for your own picture or video.
