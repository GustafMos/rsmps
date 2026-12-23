# Cloth

_Generate_

Drops a square sheet of cloth that falls and drapes over things: a tablecloth, a sheet over a ghost, a curtain from a rod. It is real cloth, so it folds and cannot go through what it lies on.

## How to use

1. Add Cloth: a sheet falls over a ball straight away. There is nothing to wire. Press play to watch it fall.
2. To drop it on your own things, wire their 3D Model into Drape over (a 3D Object, a 3D Character or a 3D Modeler: turn on its 3D Model output). The ball goes away and the sheet falls on what you wired.
3. Wire any picture or video into Cloth picture to print it on the sheet. Size is the width of the sheet. Drop height is how high above the thing it starts. Fabric changes how light and floppy it is.
4. Hold by: None lets it fall freely, Top edge or Top corners hangs it like a curtain, Four corners holds it like a tent or a hammock. Wind blows it a little. Press Put in a 3D Scene to draw it with other models. On a phone set Quality to Phone. 

## Needs to be wired

- **Drape over** _(needed)_: Optional: wire the 3D Model of a 3D Object, 3D Character or 3D Modeler to drop the cloth on it. Without one the cloth falls over its own ball.

## In more detail

A square sheet of cloth that falls and drapes over things: a tablecloth, a ghost sheet, a curtain. It falls over a ball the moment you add it. Wire 3D Models into Drape over to drop it on those instead.

## Settings

- **Cloth picture**: Wire any picture or video to show it on the cloth. Without one the cloth is this plain colour. A color, starting at #f5e69e.
- **Shape underneath**: What the cloth falls on while nothing is wired into Drape over. Wire a 3D Model there and this goes away. Choices: Ball; Box; The ground. Starts as Ball.
- **Size**: How wide the square sheet is. The ball is 1 wide, a 3D Object is about 2 wide. Starts at 2. Goes from 0.5 to 8.
- **Hold by**: None: it falls freely. Top edge or Top corners: it hangs like a curtain. Four corners: it is held like a tent or a hammock. Choices: None; Top corners; Top edge; Four corners. Starts as None.
- **Drop height**: How high above the highest thing the cloth starts. More = it falls for longer. Starts at 0.4. Goes from 0 to 5.
- **Fabric**: How light and floppy the cloth is. Choices: Silk; Cotton; Canvas; Heavy. Starts as Cotton.
- **Wind**: 0 = still air. Blows the cloth as it falls and hangs. Starts at 0. Goes from 0 to 10.
- **Wind direction**: 0 = blows to the right, 90 = away from you, -90 = toward you, 180 = to the left. Starts at 0 degrees. Goes from -180 to 180.
- **Quality**: Phone is fastest; High looks smoothest. Choices: Phone; Normal; High. Starts as Normal.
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
- **Frame size**: Fraction of the frame's shorter side. Ignored when a Camera is wired in. Starts at 0.9 of the picture size (0 to 1). Goes from 0.02 to 3.

## Wires in

- [Drape over](../wires/model.md) _(optional)_: A real 3D model made of meshes. Takes several wires.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Known limitations

No self-collision: the cloth can pass through itself.

Things that move very fast can pass through the cloth.

A cone, ring or bowl is treated as a box when the cloth lands on it.

A long thin cloth can slip through a very small object.

## Connect next

- [Cape](cape.md)
- [Flag](flag.md)
- [3D Scene](scene-3d.md)
- [3D Object](object-3d.md)
- [3D Character](character-3d.md)
