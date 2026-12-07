# Tree

_Environment_

Grows a tree as a picture with a see-through background. Use it as a sprite, or hand the 3D Model to a 3D Scene. Pick a Kind, change the Seed, set the Height.

## How to use

1. Add Tree: an oak stands there straight away. Nothing to wire. Pick a Kind (Oak, Pine, Birch, Ash, Bush or Bare for winter); Seed grows another tree of the same kind. Set Height in metres (a Bush looks right at about 1.5).
2. Pick Leaf color and Bark color, or wire your own picture into either: a leaf picture with see-through edges becomes the leaves, a bark picture wraps the trunk and branches. Turn shows another side; Leaves makes it fuller or thinner.
3. Wind makes the tree sway and the leaves flutter (0 = still); playing or exporting always moves it the same way. For a sprite: wire the Image into Pixel Art nodes (Pixelate, Palette and so on).
4. For a forest: set Variants to 6 or more (Color variety sets how much the leaf colour differs), then wire the 3D Model into Scatter on Terrain. To put it in a 3D Scene, wire the 3D Model into the scene. Advanced settings hold branch layers, crookedness, thickness and more.

## In more detail

A whole tree that grows from a few settings: oak, pine, birch, ash, bush or a bare winter tree. It draws itself with a see-through background the moment you add it, so it can go straight into Pixel Art nodes for a sprite. Turn Wind up and the branches sway and the leaves flutter. Give the 3D Model output to a 3D Scene, or ask for several Variants and plant a forest with Scatter on Terrain.

## Settings

- **Kind**: The kind of tree. Everything else fine-tunes it. Choices: Oak; Pine; Birch / Aspen; Ash; Bush; Bare winter tree. Starts as Oak.
- **Seed**: Change it to grow a different tree of the same kind. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Height**: How tall the whole tree is, in metres. A Bush looks right at about 1.5. Starts at 6. Goes from 0.2 to 60.
- **Leaf color**: Wire a picture with see-through edges to use it as the leaf. Without one the leaves are small leaf shapes (needles for Pine) in this colour. Each Kind picks its own colours until you set one. A color, starting at #478c2e.
- **Bark color**: Wire a picture to wrap it around the trunk and the branches. Without one the bark is this plain colour. Each Kind picks its own colours until you set one. A color, starting at #856142.
- **Leaves**: 0 = no leaves, 1 = a normal amount, 2 = very full. Starts at 1. Goes from 0 to 2.
- **Wind**: 0 = the tree stands still. Higher: the branches sway and the leaves flutter. Starts at 0. Goes from 0 to 10.
- **Variants**: How many different trees to grow (each from the next seed). The picture shows the first five; the 3D Model carries all of them, for Scatter on Terrain. Starts at 1. Goes from 1 to 12, whole numbers only.
- **Color variety**: How much the leaf colour differs from tree to tree (Variants) and from leaf to leaf. Starts at 0.3. Goes from 0 to 1.
- **Turn**: Look at the tree from another side (the picture only; a wired Camera decides for itself). Starts at 0 degrees. Goes from -180 to 180.
- **Detail** _(advanced)_: Low is lightest for a phone, High is smoothest and leafiest. Choices: Low; Normal; High. Starts as Normal.
- **Branch layers** _(advanced)_: -1 = the kind's own. 0 = just a trunk, 3 = branches on branches on branches. Starts at -1. Goes from -1 to 3, whole numbers only.
- **Branch count** _(advanced)_: 1 = the kind's own. Lower: fewer branches. Higher: more. Starts at 1. Goes from 0 to 2.5.
- **Branch spread** _(advanced)_: How far out the branches reach from their parent. Lower: upright. Higher: wide and flat. Starts at 1. Goes from 0.3 to 1.6.
- **Crookedness** _(advanced)_: 0 = straight branches, higher = more bent and twisted. Starts at 1. Goes from 0 to 3.
- **Twist** _(advanced)_: How much the trunk and branches spiral as they grow. Starts at 1. Goes from 0 to 3.
- **Trunk length** _(advanced)_: Longer: a taller bare trunk. Starts at 1. Goes from 0.2 to 2.
- **Branch length** _(advanced)_: Starts at 1. Goes from 0.2 to 2.5.
- **Trunk thickness** _(advanced)_: Starts at 1. Goes from 0.3 to 3.
- **Thin tips** _(advanced)_: How much the trunk and branches get thinner toward their ends. Starts at 1. Goes from 0 to 1.4.
- **Leaf size** _(advanced)_: Starts at 1. Goes from 0.2 to 3.
- **Move X** _(advanced)_: Scene units (metres). Starts at 0. Goes from -50 to 50.
- **Move Y** _(advanced)_: Up is positive. Starts at 0. Goes from -50 to 50.
- **Move Z** _(advanced)_: Away from the camera is positive. Starts at 0. Goes from -50 to 50.
- **Size** _(advanced)_: Scales the whole tree (and every variant) in the 3D Model. Starts at 1. Goes from 0.01 to 20.
- **Rotate** _(advanced)_: Turns the tree itself around its trunk (in the 3D Model too). Starts at 0 degrees. Goes from -360 to 360.
- **Light azimuth** _(advanced)_: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Ambient light** _(advanced)_: Starts at 0.5. Goes from 0 to 1.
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
- **Frame size** _(advanced)_: Fraction of the frame's shorter side. Ignored when a Camera is wired in. Starts at 1.4 of the picture size (0 to 1). Goes from 0.02 to 3.

## Wires in

- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Connect next

- [3D Scene](scene-3d.md)
- [3D Camera](camera.md)
- [Flag](flag.md)
