# Flowers

_Environment_

Grows a clump of flowers as a picture with a see-through background. Use it as a sprite, or hand the 3D Model to a 3D Scene.

## How to use

1. Add Flowers: a clump of daisies stands there straight away. Nothing to wire. Pick a Kind (Daisy, Tulip, Poppy, Lavender or Wildflower mix); Seed gives another clump.
2. Height is in metres (0 = each Kind's own height). Count is how many stems. Pick Petal color and Centre color, or wire your own picture into Petal color. Wind sways the stems (0 = still); playing or exporting always moves them the same way.
3. For a sprite: wire the Image into Pixel Art nodes (Pixelate, Palette and so on).
4. To cover land: set Variants to 4 or more, then wire the 3D Model into Scatter on Terrain (it takes several wires, so trees, grass and flowers can go into the same one). To put it in a 3D Scene, wire the 3D Model into the scene. Advanced settings hold petal size, petal count, leaf color and Low detail for phones.

## In more detail

A small clump of flowers, made for you: daisies, tulips, poppies, lavender or a wildflower mix. It draws itself with a see-through background the moment you add it, so it can go straight into Pixel Art nodes for a sprite. Turn Wind up and the stems sway. Give the 3D Model output to a 3D Scene, or scatter many clumps over land with Scatter on Terrain.

## Settings

- **Kind**: The sort of flower. It sets the shape and the colours; the other settings fine-tune it. Choices: Daisy; Tulip; Poppy; Lavender; Wildflower mix. Starts as Daisy.
- **Seed**: Change it to get a different clump of the same kind. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Height**: How tall the stems are, in metres. 0 = the kind's own (a Daisy 30 cm, a Poppy 50 cm). Starts at 0. Goes from 0 to 3.
- **Count**: How many stems are in the clump. Starts at 5. Goes from 1 to 24, whole numbers only.
- **Petal color**: Wire a picture to draw it on every petal. Without one the petals are this plain colour. Each Kind picks its own colours until you set one. A color, starting at #f5f5eb.
- **Centre color**: The middle of a Daisy or Poppy. Each Kind picks its own until you set one. A color, starting at #f5c21a.
- **Wind**: 0 = the stems stand still. Higher: they sway and nod. Starts at 0. Goes from 0 to 10.
- **Variants**: How many different clumps to make (each from the next seed). The picture shows the first five; the 3D Model holds all of them, for Scatter on Terrain. Starts at 1. Goes from 1 to 12, whole numbers only.
- **Petal size** _(advanced)_: 1 = the kind's own. Higher: bigger flower heads. Starts at 1. Goes from 0.3 to 3.
- **Petal count** _(advanced)_: 0 = the kind's own. Otherwise the number of petals in each flower. Starts at 0. Goes from 0 to 24, whole numbers only.
- **Leaf color** _(advanced)_: The colour of the stems and leaves. A color, starting at #337529.
- **Color variety** _(advanced)_: How much the colour differs from flower to flower and from clump to clump (Variants). Starts at 0.4. Goes from 0 to 1.
- **Detail** _(advanced)_: Low is lightest for a phone (fewer leaves and florets). High is smoother. Choices: Low; Normal; High. Starts as Normal.
- **Turn** _(advanced)_: Look at the flowers from another side (the picture only; a wired Camera decides for itself). Starts at 0 degrees. Goes from -180 to 180.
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
- [Grass](grass.md)
- [Tree](tree.md)
- [3D Scene](scene-3d.md)
