# Surface from Points

_Points_

Joins points into a surface. A flat cloud (like the points of a picture) becomes a sheet; any cloud can be shrink wrapped.

## How to use

1. Wire Points in (for example from To Points). A skin shows as a picture straight away.
2. Pick How: Flat sheet joins each point to its neighbours as seen from the front, from above or from the side (it picks the flattest view by itself). Wrap around covers the whole cloud like shrink wrap.
3. The colors and directions of the points are kept on the surface. Wire the 3D Model output into a 3D Scene, or into Stick to Surface.
4. Up to 100,000 points are used; a bigger cloud is thinned out evenly. The Points output is the same points with the faces attached, so a Points wire into a 3D Model socket gives this surface.

## Needs to be wired

- **Points** _(needed)_: Wire Points in (for example from To Points).

## In more detail

Stretches a skin over a cloud of points and gives it as a 3D Model: a flat sheet that joins neighbouring points into triangles (the points of a picture become a sheet), or a shrink wrap round the whole cloud. The points' colors and directions go into the model.

## Settings

- **How**: Flat sheet: neighbouring points are joined into triangles, as seen from one side (good for a picture or a landscape of points). Wrap around: one skin round the whole cloud, like shrink wrap (it fills in every dent). Choices: Flat sheet; Wrap around. Starts as Flat sheet.
- **Seen from** _(advanced)_: Which side the flat sheet is made from. Automatic picks the side the cloud is flattest along. Choices: Automatic; The front; Above; The side. Starts as Automatic.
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

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Picture](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.
- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Connect next

- [To Points](to-points.md)
- [Stick to Surface](stick-to-surface.md)
- [3D Scene](scene-3d.md)
- [Metaballs](blobs-from-points.md)
