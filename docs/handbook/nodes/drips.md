# Drip Trail

_Generate_

Drops fall from a point and stay where they land, as small stains or a growing pool.

## How to use

1. Add it: drops already fall from a still point and make a pool. Wire a Motion into Motion (a Follow Path, or the Bone motion of a 3D Character) and they leave a trail behind it.
2. Wire a ground model (a terrain or a shape) into Surface so the stains lie on it, then wire 3D Model into a 3D Scene together with the ground.
3. Every sets how often, Drop size and Stain size how big, Spread the little splashes, Start and Stop when it runs. Rate at end lets it drip faster as time goes.

## In more detail

Drops that fall from a point now and then and leave marks where they land: a trail behind something that moves, a growing pool under something still. For paint, water, oil or blood. Wire a Motion for the point and a ground model to land on.

## Settings

- **Every**: About how long from one drop to the next. Starts at 0.5 seconds. Goes from 0.03 to 20.
- **Irregular**: 0 = like a clock. 1 = sometimes two close together, sometimes a pause. Starts at 0.6. Goes from 0 to 1.
- **Rate at start** _(advanced)_: How many times as often it drips at the start. Starts at 1. Goes from 0.05 to 20.
- **Rate at end** _(advanced)_: How many times as often it drips at Stop (or after 20 seconds). Starts at 1. Goes from 0.05 to 20.
- **Drop size**: Width of a falling drop in scene units. Starts at 0.03. Goes from 0.002 to 2.
- **Stain size**: Width of the mark a drop leaves. Starts at 0.1. Goes from 0.005 to 5.
- **Spread**: Little splashes round each mark. Starts at 0.4. Goes from 0 to 1.
- **Soak**: The mark grows and darkens a little after it lands. Starts at 0.5. Goes from 0 to 1.
- **Pool limit**: Widest a pool gets when the point stands still. Starts at 0.7. Goes from 0.02 to 10.
- **Color**: A color, starting at #660404.
- **Start**: When the first drop lets go. Starts at 0 seconds. Goes from 0 to 36000.
- **Stop**: No new drops after this. 0 = never stops. Starts at 0 seconds. Goes from 0 to 36000.
- **Seed** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **From ahead** _(advanced)_: Moves the dripping point ahead of the Motion, along the way it is turned. Starts at 0. Goes from -5 to 5.
- **From the side** _(advanced)_: Starts at 0. Goes from -5 to 5.
- **From above** _(advanced)_: Starts at 0. Goes from -5 to 5.
- **Gravity** _(advanced)_: Starts at 9.8. Goes from 0.5 to 200.
- **Floor height** _(advanced)_: Where drops land with no Surface wired, or off it. Starts at 0. Goes from -100 to 100.
- **View: turn** _(advanced)_: Which side it is seen from. Ignored when a Camera is wired in. Starts at 30 degrees. Goes from -180 to 180.
- **View: height** _(advanced)_: How high the built-in camera looks down from. Ignored when a Camera is wired in. Starts at 28 degrees. Goes from -80 to 89.
- **Frame X** _(advanced)_: Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame Y** _(advanced)_: Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame size** _(advanced)_: How much of the frame everything fills. Ignored when a Camera is wired in. Starts at 1.1 of the picture size (0 to 1). Goes from 0.02 to 3.
- **Built-in camera** _(advanced)_: Choices: Perspective; Orthographic. Starts as Perspective.
- **Perspective** _(advanced)_: Starts at 30 degrees. Goes from 5 to 90.
- **Light azimuth** _(advanced)_: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Shininess** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Highlight focus** _(advanced)_: Starts at 32. Goes from 2 to 256.
- **Cel shading** _(advanced)_: Posterises the light into a few flat bands. Great for pixel art. A switch, off to start with.
- **Shading bands** _(advanced)_: Starts at 3. Goes from 2 to 8, whole numbers only.
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera with "Match the room's light"), use it instead of the light below. No effect with other cameras. A switch, on to start with.

## Wires in

- [Motion](../wires/motion.md) _(optional)_: Where a 3D object is and how it is turned (position, rotation, size).
- [Surface](../wires/model.md) _(optional)_: A real 3D model made of meshes.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Connect next

- [3D Character](character-3d.md)
- [Follow Path](follow-path.md)
- [3D Scene](scene-3d.md)
- [Footprints](footprints.md)
