# Scatter on Terrain

_Environment_

Puts many copies of a 3D model (a Tree, a Rock...) on the ground of a terrain, each a little different in size and heading, and never inside each other.

## How to use

1. Wire a terrain into Terrain. A forest of simple trees appears on the land at once.
2. Wire a Tree or Rock node into 3D Models to plant that instead. Wire several and every copy picks one of them (a Tree with Variants plants all its kinds).
3. Amount is how many, Seed makes another forest, Spacing keeps them apart. Wire a mask (Height Mask, Slope Mask) into Where to grow them only on the white parts.
4. To see them, wire the 3D Model output into Terrain 3D's 3D Models and keep Land height the same as Terrain 3D's Height. Many trees? Detail far away (Advanced settings) draws lighter trees where they are small or many.

## Needs to be wired

- **Terrain** _(needed)_: The land to plant on: Mountains, Hills or any black Terrain node.

## In more detail

Plants copies of 3D models on the land of a terrain: a forest of trees, a field of rocks. Wire a terrain in and a forest of simple trees appears at once. Wire Tree or Rock nodes into 3D Models to plant those instead (each copy picks one at random). A mask in Where keeps them to the places you choose. Wire the 3D Model output into Terrain 3D to see them standing in the land.

## Settings

- **Amount**: How many copies to plant. If the land is too crowded to fit them, there are fewer. Starts at 80. Goes from 1 to 2000, whole numbers only.
- **Seed**: Another number plants a different forest. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Size**: How tall the tallest copy is, in scene units (the land is 6 wide by default). Models you wire in keep their sizes relative to each other. Starts at 0.35. Goes from 0.02 to 5.
- **Size variation**: 0 = all the same size. Higher = some small, some big. Starts at 0.3. Goes from 0 to 1.
- **Random turn**: Turn every copy to a different heading, so they do not look alike. A switch, on to start with.
- **Spacing**: The least distance between two copies, in scene units. 0 lets them touch. Starts at 0.25. Goes from 0 to 5.
- **Lean with slope**: 0 = always upright. 1 = tips to follow the ground (good for rocks). Starts at 0.2. Goes from 0 to 1.
- **Land height**: Keep it equal to Terrain 3D's Height (default 1.5), or the copies float above or sink into the land. Starts at 1.5. Goes from 0 to 20.
- **Detail far away** _(advanced)_: Trees (from a Tree node) that are small in the picture, or many in number, are drawn with a lighter version that looks nearly the same. Full always draws every leaf (slow with many trees). Fast goes lighter sooner. Choices: Full; Balanced; Fast. Starts as Balanced.
- **Not steeper than** _(advanced)_: Keeps copies off cliffs: no copy stands on ground steeper than this. Starts at 45 degrees. Goes from 0 to 90.
- **Sink into ground** _(advanced)_: How far the foot of every copy goes below the surface, so none float on a slope. Starts at 0.02. Goes from -1 to 2.
- **Colour variety** _(advanced)_: Every copy gets a slightly different shade, so a forest is not one green. Starts at 0.15. Goes from 0 to 1.
- **Land width** _(advanced)_: Keep it equal to Terrain 3D's Width (default 6). Starts at 6. Goes from 0.5 to 100.
- **Land Move X** _(advanced)_: Keep it equal to Terrain 3D's Move X. Starts at 0. Goes from -50 to 50.
- **Land Move Y** _(advanced)_: Keep it equal to Terrain 3D's Move Y. Starts at 0. Goes from -20 to 20.
- **Land Move Z** _(advanced)_: Keep it equal to Terrain 3D's Move Z. Starts at 0. Goes from -50 to 50.
- **Land look** _(advanced)_: How the land is coloured in this node's own picture. Choices: Natural; Desert; Snowy; Volcanic; Clay. Starts as Natural.
- **Turn** _(advanced)_: Walk around the land in this node's picture. Used only when no Camera is wired. Starts at 30 degrees. Goes from -180 to 180.
- **Tilt** _(advanced)_: How high you look from. Used only when no Camera is wired. Starts at 35 degrees. Goes from 3 to 89.
- **Size in picture** _(advanced)_: Used only when no Camera is wired. Starts at 1. Goes from 0.3 to 6.
- **Light azimuth** _(advanced)_: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Shininess** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Highlight focus** _(advanced)_: Starts at 32. Goes from 2 to 256.
- **Cel shading** _(advanced)_: Posterises the light into a few flat bands. Great for pixel art. A switch, off to start with.
- **Shading bands** _(advanced)_: Starts at 3. Goes from 2 to 8, whole numbers only.
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera with "Match the room's light"), use it instead of the light below. No effect with other cameras. A switch, on to start with.

## Wires in

- [Terrain](../wires/terrain.md) _(needed)_: A landscape height map.
- [3D Models](../wires/model.md) _(optional)_: A real 3D model made of meshes. Takes several wires.
- [Where](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Connect next

- [Terrain 3D](terrain-3d.md)
- [Height Mask](terrain-height-mask.md)
- [Slope Mask](terrain-slope-mask.md)
- [Tree](tree.md)
- [Terrain to 3D Model](terrain-model.md)
