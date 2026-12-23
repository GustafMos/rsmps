# Cape

_Generate_

Puts a cape on a 3D Character. The cape hangs from the shoulders, swings when the character moves and flutters in the wind. It is real cloth, so it cannot go through the body, the legs or the arms.

## How to use

1. On a 3D Character, press Add a cape. It adds this node and wires the character in for you. (By hand: turn on the 3D Model output of the 3D Character and wire it into Character.) The picture shows the character with its cape: press play and the cape moves.
2. Wire any picture or video into Cape picture to print it on the cape. Without one the cape is a plain colour. Length is how far down the back it hangs, Width how wide it is, Fabric how light and floppy.
3. Wind and Wind direction make it flutter (0 = hanging still). Gusts make the wind swell and drop. On a phone set Quality to Phone.
4. Press Put in a 3D Scene to draw the caped character together with other models. 

## Needs to be wired

- **Character** _(needed)_: Wire a 3D Character's 3D Model in (turn on its 3D Model output, or press Add a cape on the character).

## In more detail

Puts a cape on a 3D Character. It hangs from the shoulders, follows the body and flutters in the wind, as real cloth that cannot go through the body. Wire a 3D Character's 3D Model in; the picture shows the caped character straight away, and the 3D Model output carries it on to a 3D Scene.

## Settings

- **Cape picture**: Wire any picture or video to show it on the cape. Without one the cape is this plain colour. A color, starting at #b81424.
- **Length**: How far down the back it hangs. 1 = all the way to the feet. Starts at 0.75. Goes from 0.15 to 1.1.
- **Width**: 1 = as wide as the shoulders. Wider = the cape spreads out and folds at the sides. Starts at 2.4. Goes from 0.5 to 3.
- **Fabric**: How light and floppy the cloth is. Choices: Silk; Cotton; Canvas; Heavy. Starts as Cotton.
- **Wind**: 0 = still air: the cape hangs straight. A little wind keeps it moving even when the character stands still. Starts at 1. Goes from 0 to 10.
- **Wind direction**: Which way the wind comes from, around the character. 0 = from the front (the cape streams out behind), 80 = from its left side (the cape shows beside it from the front), 180 = from behind, -90 = from its right. Starts at 15 degrees. Goes from -180 to 180.
- **Gusts**: 0 = steady wind. Higher = the wind swells and drops and the cape ripples more. Starts at 0.3. Goes from 0 to 1.
- **Quality**: Phone is fastest; High looks smoothest. Choices: Phone; Normal; High. Starts as Normal.
- **Loop seam** _(advanced)_: What happens when Loop brings you back to the start. Blend: the last moments ease into how the loop begins, so the cape never jumps. Start over: it jumps back to the start. No effect with Loop off. Choices: Blend; Start over. Starts as Blend.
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
- **View from**: Which side the built-in camera looks from. Behind at an angle shows the whole cape. Ignored when a Camera is wired in. Choices: Behind at an angle; Front; Side. Starts as Behind at an angle.
- **Perspective**: Starts at 30 degrees. Goes from 5 to 90.
- **Frame X**: Ignored when a Camera is wired in. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame Y**: Position in the frame (built-in camera only). Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame size**: Fraction of the frame's shorter side. Ignored when a Camera is wired in. Starts at 0.85 of the picture size (0 to 1). Goes from 0.02 to 3.

## Wires in

- [Character](../wires/model.md) _(optional)_: A real 3D model made of meshes.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Known limitations

No self-collision: the cloth can pass through itself.

Things that move very fast can pass through the cloth.

Very loose clothes in a character file can poke through the cape by a couple of centimetres.

With a live camera behind the character, the cape may not match the picture exactly.

## Connect next

- [3D Character](character-3d.md)
- [3D Scene](scene-3d.md)
- [Flag](flag.md)
- [Cloth](cloth.md)
- [3D Camera](camera.md)

## See it working

These templates use it. Open one and press play.

- **Caped hero** (template): A 3D mannequin with a cape that hangs from its shoulders and flutters in the wind. Wire a Body Pose in to make the hero move.
