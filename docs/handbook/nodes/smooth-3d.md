# Smooth 3D

_Generate_

Rounds off a 3D Model: it cuts every triangle into four and softens the shape, so blocky meshes look smooth.

## How to use

1. Wire a 3D Model into this node (the 3D Model output of a 3D Object, 3D Modeler or a loaded file).
2. Raise Smoothness to round it more. Each step makes four times as many triangles; it stops at 1.5 million.
3. Set Shading to Flat if you want the little facets to show.
4. Wire the 3D Model output on, for example into Noise Deform 3D or a 3D Scene.

## Needs to be wired

- **3D Model** _(needed)_: Wire a 3D Model in.

## In more detail

Rounds off a 3D Model and gives it more detail, so blocky shapes look soft. For 3D Models; for Solids use Bevel 3D. Stops at 1.5 million triangles.

## Settings

- **Smoothness**: How many times it is smoothed. Each step makes 4 times as many triangles. Starts at 1. Goes from 1 to 3, whole numbers only.
- **Shading**: Smooth hides the facets; Flat shows each little triangle. Choices: Smooth; Flat. Starts as Smooth.

## Wires in

- [3D Model](../wires/model.md) _(needed)_: A real 3D model made of meshes.

## Wires out

- [3D Model](../wires/model.md): A real 3D model made of meshes.
- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Noise Deform 3D](lumpy-3d.md)
- [3D Modeler](modeler-3d.md)
- [3D Object](object-3d.md)
- [3D Scene](scene-3d.md)
