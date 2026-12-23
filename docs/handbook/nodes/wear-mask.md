# Wear Mask

_Generate_

Finds the worn, dirty or mossy places of a 3D model from its shape. The picture shows them in white.

## How to use

1. Pick what to mark with Marks, then set Width, Strength and Breakup.
2. Wire Surface mask into Where on a Mix Material: material B shows only in the white places.
3. Or wire it into Where on a Scatter on Surface: copies grow only there.
4. Show on takes a 3D Model to preview on. It changes only the picture here, not the mask.

## In more detail

Marks the places of a 3D model where wear, dirt or growth would be, worked out from its shape: outer edges, inner corners, faces that look up, near the ground or under ledges. It fits any model its material is put on. The picture shows it in white on an example block, or on the model wired into Show on; that wire only changes the picture, never the mask.

## Settings

- **Marks**: Choices: Outer edges; Inner corners; Facing up; Near the ground; Under ledges. Starts as Outer edges.
- **Width**: How far the marks reach from an edge or corner, in scene units. From the ground and under ledges they reach three times as far. Starts at 0.08. Goes from 0.005 to 5.
- **Strength**: How much of that reach is covered. 0 = nothing. Starts at 0.6. Goes from 0 to 1.
- **Breakup**: How ragged and patchy the border is. Starts at 0.5. Goes from 0 to 1.
- **Streaks**: Draws the raggedness out up and down, like runs of rain. Under ledges, from 0.5 up: separate thin runs that fade out downward. Starts at 0. Goes from 0 to 1.
- **Breakup size** _(advanced)_: Size of the patches and ragged bits, in scene units. Starts at 0.08. Goes from 0.005 to 2.
- **Softness** _(advanced)_: How soft the border is. Starts at 0.2. Goes from 0 to 1.
- **Invert** _(advanced)_: Marks everything except these places. A switch, off to start with.
- **Seed** _(advanced)_: Another pattern of breakup. Starts at 1. Goes from 0 to 996, whole numbers only.
- **Top is** _(advanced)_: The model’s top turns with the model. Straight up always faces up in the scene (snow). Choices: The model’s top; Straight up. Starts as The model’s top.
- **Other objects too** _(advanced)_: Dirt also gathers where another object in the same 3D Scene touches this one. A switch, on to start with.

## Wires in

- [Only within](../wires/surface.md) _(optional)_: Which places of a 3D model are worn, dirty or overgrown (edges, corners, tops), worked out from its shape on whatever model it reaches.
- [Painted mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Show on](../wires/model.md) _(optional)_: A real 3D model made of meshes.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Surface mask](../wires/surface.md): Which places of a 3D model are worn, dirty or overgrown (edges, corners, tops), worked out from its shape on whatever model it reaches.
- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Mix Material](mix-material.md)
- [Scatter on Surface](scatter-surface.md)
- [Material](material.md)

## See it working

These templates use it. Open one and press play.

- **Worn and mossy** (template): A stone block with moss and small leaves on top and dirt in its corners, placed by its shape. Change the shape on the 3D Modeler and the moss follows.
