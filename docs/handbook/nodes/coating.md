# Coating

_Generate_

Covers the top of a 3D model with a thick soft layer that has a wavy edge and drips, like icing on a donut or snow on a rock.

## How to use

1. Wire the 3D Model output of a 3D Object or 3D Modeler into 3D Model.
2. Set Color (or wire a Material to give the layer its own look). How far down, Thickness, Wavy edge and Drips shape it; Seed gives a different random edge. The layer turns with the model; set Top is to Straight up for snow.
3. Wire this node’s 3D Model output into the same 3D Scene as the model you coated, so the two are drawn together.

## Needs to be wired

- **3D Model** _(needed)_: Wire a 3D Model in (from a 3D Object or 3D Modeler).

## In more detail

Covers the top of any 3D model with a thick, soft layer that has a wavy edge and drips: icing on a donut, chocolate on a cake, snow on a rock, glaze on a cookie. The layer is its own 3D Model, so it can have its own color or Material.

## Settings

- **Color**: The color of the layer. Ignored when a Material is wired in. A color, starting at #f29bc0.
- **How far down**: 0 = just a cap on the very top, 1 = covers everything. Starts at 0.5. Goes from 0 to 1.
- **Thickness**: How thick the layer is, as a fraction of the model’s size. Starts at 0.04. Goes from 0.005 to 0.2.
- **Wavy edge**: 0 = a straight line round the model, 1 = a very wobbly edge. Starts at 0.5. Goes from 0 to 1.
- **Drips**: 0 = none. Higher gives more and longer drips hanging below the edge. Starts at 0.5. Goes from 0 to 1.
- **Seed**: A different number gives a different random edge and drips. Starts at 1. Goes from 0 to 999, whole numbers only.
- **Top is**: The model’s top turns with the model (icing on a donut). Straight up always faces up in the scene (snow on a rock). Choices: The model’s top; Straight up. Starts as The model’s top.
- **Edge roundness** _(advanced)_: How puffy and round the thick edge is. Starts at 0.6. Goes from 0 to 1.
- **Detail** _(advanced)_: How finely the surface is divided first. Higher is smoother but slower. Starts at 0.5. Goes from 0 to 1.

## Wires in

- [3D Model](../wires/model.md) _(needed)_: A real 3D model made of meshes.
- [Material](../wires/material.md) _(optional)_: What the surface of a 3D object looks like (color, shine, texture).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [3D Model](../wires/model.md): A real 3D model made of meshes.
- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [3D Object](object-3d.md)
- [3D Modeler](modeler-3d.md)
- [3D Scene](scene-3d.md)
- [Material](material.md)

## See it working

These templates use it. Open one and press play.

- **Donut with sprinkles** (template): A lumpy dough ring with pink icing, sprinkles on top, a plate, soft studio light and a blurred background. Change the colors and counts.
