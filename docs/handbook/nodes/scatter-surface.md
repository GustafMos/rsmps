# Scatter on Surface

_Generate_

Covers the surface of a 3D model with many small copies of a thing, like sprinkles on a donut.

## How to use

1. Wire the 3D Model output of your model (for example a 3D Object) into Surface.
2. Optional: wire your own 3D object (or several, mixed at random) into Things to scatter. A Palette in Colors picks the colors.
3. Optional: wire a Wear Mask or a painted mask into Where: copies grow only where it is white (moss in corners, barnacles near the ground).
4. Change How many, Size, Lie flat / Stand up, and Only on top (1 = only the upward facing parts). Seed gives a different random layout. The copies turn with the surface; Top is, under advanced, can keep the top facing straight up. Wire this node's 3D Model output into the same 3D Scene as the surface, so both are drawn together.

## Needs to be wired

- **Surface** _(needed)_: Wire a 3D Model in (for example a 3D Object's 3D Model output).

## In more detail

Puts many copies of a small 3D object onto the surface of a 3D model: sprinkles on icing, pebbles on a rock, flowers on a hill. Wire several objects to mix them, or a Tree with Variants for different trees. Without your own object it scatters tiny colorful sprinkles. Where takes a Wear Mask or a painted mask: copies grow only where it is white.

## Settings

- **How many**: Starts at 400. Goes from 1 to 20000, whole numbers only.
- **Size**: 1 = each copy is about a 25th of the surface's size. Starts at 1. Goes from 0.1 to 5.
- **Size variety**: Starts at 0.3. Goes from 0 to 1.
- **How they sit**: Choices: Lie flat; Stand up; Any way. Starts as Lie flat.
- **Only on top**: 0 = everywhere. 1 = only where the surface faces straight up. Starts at 0. Goes from 0 to 1.
- **Spacing**: Keeps copies apart so they do not overlap. If there is no room, fewer are placed. Starts at 0. Goes from 0 to 1.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Sink in** _(advanced)_: Pushes copies into the surface (positive) or lifts them off it (negative). Starts at 0. Goes from -1 to 1.
- **Turn variety** _(advanced)_: How much each copy tilts away from sitting neatly. Starts at 0.2. Goes from 0 to 1.
- **Top is** _(advanced)_: The model’s top turns with the model (icing on a donut). Straight up always faces up in the scene (snow on a rock). Choices: The model’s top; Straight up. Starts as The model’s top.

## Wires in

- [Surface](../wires/model.md) _(needed)_: A real 3D model made of meshes.
- [Things to scatter](../wires/model.md) _(optional)_: A real 3D model made of meshes. Takes several wires.
- [Colors](../wires/palette.md) _(optional)_: A list of colors.
- [Where](../wires/surface.md) _(optional)_: Which places of a 3D model are worn, dirty or overgrown (edges, corners, tops), worked out from its shape on whatever model it reaches.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [3D Model](../wires/model.md): A real 3D model made of meshes.
- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [3D Object](object-3d.md)
- [3D Array](array-3d.md)
- [3D Scene](scene-3d.md)

## See it working

These templates use it. Open one and press play.

- **Worn and mossy** (template): A stone block with moss and small leaves on top and dirt in its corners, placed by its shape. Change the shape on the 3D Modeler and the moss follows.
- **Donut with sprinkles** (template): A lumpy dough ring with pink icing, sprinkles on top, a plate, soft studio light and a blurred background. Change the colors and counts.
