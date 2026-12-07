# Grass

_Environment_

Grows a clump of grass as a picture with a see-through background. Use it as a sprite, or hand the 3D Model to a 3D Scene.

## How to use

1. Add Grass: a clump of meadow grass stands there straight away. Nothing to wire. Pick a Kind (Lawn, Meadow grass, Dry grass, Reeds or Fern); Seed gives another clump.
2. Height is in metres (0 = each Kind's own height). Thickness is how many blades, Patch size how wide the clump is. Pick Grass color (the roots) and Tip color, or wire a picture into Grass color: its bottom colours the roots and its top the tips.
3. Wind sways the blades (0 = still); playing or exporting always moves them the same way. For a sprite: wire the Image into Pixel Art nodes (Pixelate, Palette and so on).
4. To cover land: set Variants to 4 or more, then wire the 3D Model into Scatter on Terrain (it takes several wires). To put it in a 3D Scene, wire the 3D Model into the scene. Advanced settings hold blade width, lean, colour variety and Low detail for phones.

## In more detail

A clump of grass blades, made for you: lawn, meadow grass, dry grass, reeds or a fern. It draws itself with a see-through background the moment you add it, so it can go straight into Pixel Art nodes for a sprite. Turn Wind up and the blades sway. Give the 3D Model output to a 3D Scene, or scatter hundreds of clumps over land with Scatter on Terrain.

## Settings

- **Kind**: The sort of grass. It sets height, thickness and colours; the other settings fine-tune it. Choices: Lawn; Meadow grass; Dry grass; Reeds; Fern. Starts as Meadow grass.
- **Seed**: Change it to get a different clump of the same kind. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Height**: How tall the blades are, in metres. 0 = the kind's own (Lawn 9 cm, Meadow 60 cm, Reeds 1.8 m). Starts at 0. Goes from 0 to 5.
- **Patch size**: How wide the clump is, in metres. Starts at 0.5. Goes from 0.05 to 5.
- **Thickness**: 0 = a few thin blades, 1 = a dense clump. More blades means more triangles. Starts at 0.5. Goes from 0 to 1.
- **Grass color**: The colour at the roots. Wire a picture to colour the blades with it: the bottom of the picture is the roots, the top is the tips. Each Kind picks its own colours until you set one. A color, starting at #33731f.
- **Tip color**: The colour at the tips of the blades. Ignored when a picture is wired into Grass color. A color, starting at #94c747.
- **Wind**: 0 = the blades stand still. Higher: they sway in waves. Starts at 0. Goes from 0 to 10.
- **Variants**: How many different clumps to make (each from the next seed). The picture shows the first five; the 3D Model holds all of them, for Scatter on Terrain. Starts at 1. Goes from 1 to 12, whole numbers only.
- **Blade width** _(advanced)_: 1 = the kind's own. Higher: broader blades. Starts at 1. Goes from 0.2 to 4.
- **Lean** _(advanced)_: 0 = straight up. 1 = the kind's own. 2 = flopping over. Starts at 1. Goes from 0 to 2.
- **Color variety** _(advanced)_: How much the colour differs from blade to blade and from clump to clump (Variants). Starts at 0.4. Goes from 0 to 1.
- **Detail** _(advanced)_: Low is lightest for a phone (fewer, simpler blades). High is smoother and denser. Choices: Low; Normal; High. Starts as Normal.
- **Turn** _(advanced)_: Look at the grass from another side (the picture only; a wired Camera decides for itself). Starts at 0 degrees. Goes from -180 to 180.
- **Light azimuth** _(advanced)_: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Ambient light** _(advanced)_: Starts at 0.55. Goes from 0 to 1.
- **Shininess** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Highlight focus** _(advanced)_: Starts at 32. Goes from 2 to 256.
- **Cel shading** _(advanced)_: Posterises the light into a few flat bands. Great for pixel art. A switch, off to start with.
- **Shading bands** _(advanced)_: Starts at 3. Goes from 2 to 8, whole numbers only.
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera with "Match the room's light"), use it instead of the light below. No effect with other cameras. A switch, on to start with.
- **Ground shadow** _(advanced)_: The object casts a shadow on an invisible floor under it. Over a photo or the AR camera it darkens the real floor. A switch, off to start with.
- **Shadow strength** _(advanced)_: 0 = no shadow, 1 = fully black. Starts at 0.6. Goes from 0 to 1.
- **Shadow softness** _(advanced)_: Sharp to very soft edge. Starts at 0.35. Goes from 0 to 1.
- **Ground height** _(advanced)_: 0 puts the floor at the lowest point of the object (in AR: on the surface you placed it on). Positive raises it, negative lowers it. Starts at 0. Goes from -10 to 10.
- **Built-in camera** _(advanced)_: Choices: Perspective; Orthographic. Starts as Perspective.
- **Perspective** _(advanced)_: Starts at 30 degrees. Goes from 5 to 90.
- **Frame X** _(advanced)_: Ignored when a Camera is wired in. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame Y** _(advanced)_: Position in the frame (built-in camera only). Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame size** _(advanced)_: Fraction of the frame's shorter side. Ignored when a Camera is wired in. Starts at 1.2 of the picture size (0 to 1). Goes from 0.02 to 3.

## Wires in

- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Connect next

- [Scatter on Terrain](scatter-terrain.md)
- [Tree](tree.md)
- [Flowers](flowers.md)
- [3D Scene](scene-3d.md)
