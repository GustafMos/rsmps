# Decal

_Generate_

Puts a picture onto the surface of a 3D model: one sticker where you choose, or many small picture cards scattered over it (stars on a donut, a logo on a can).

## How to use

1. Wire the 3D Model output of your model (for example a 3D Object) into Surface, and a picture into Picture. Use a picture with a see-through background (a Text or Shape) so only the shape sticks.
2. Place = One sticker: move Around and Up-down to choose the spot, then Size and Turn.
3. Place = Scatter many: set How many, Size and Seed. Only on top keeps cards on the upward facing parts.
4. Wire this node's 3D Model output into the same 3D Scene as the surface, so both are drawn together.

## Needs to be wired

- **Surface** _(needed)_: Wire a 3D Model in (for example a 3D Object's 3D Model output).
- **Picture** _(needed)_: Wire a picture in.

## In more detail

Sticks a picture onto a 3D model like a sticker, label or logo, or scatters many small copies of the picture over it. Transparent parts of the picture stay see-through.

## Settings

- **Place**: Choices: One sticker; Scatter many. Starts as One sticker.
- **Around**: Walks around the model once. 0 = the side facing the front. Starts at 0. Goes from 0 to 1.
- **Up-down**: 0 = bottom, 1 = top. Starts at 0.5. Goes from 0 to 1.
- **Size**: One sticker: its width as part of the model's size. Many: 1 = each card is about a 20th of it. Starts at 0.4. Goes from 0.01 to 2.
- **Turn**: Starts at 0 degrees. Goes from -180 to 180.
- **How many**: Starts at 60. Goes from 1 to 5000, whole numbers only.
- **Size variety**: Starts at 0.3. Goes from 0 to 1.
- **Only on top**: 0 = everywhere. 1 = only where the surface faces straight up. Starts at 0. Goes from 0 to 1.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Moves with** _(advanced)_: The model = the sticker stays on its spot when the model turns. Nothing = Around and Up-down are measured in the scene, so the sticker slides over a turning model. Choices: The model; Nothing. Starts as The model.

## Wires in

- [Surface](../wires/model.md) _(needed)_: A real 3D model made of meshes.
- [Picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [3D Model](../wires/model.md): A real 3D model made of meshes.
- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Scatter on Surface](scatter-surface.md)
- [3D Object](object-3d.md)
- [3D Scene](scene-3d.md)
