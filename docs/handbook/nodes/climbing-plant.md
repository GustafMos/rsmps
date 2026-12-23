# Climbing Plant

_Generate_

Grows ivy over a 3D model. It shows on an example block until you wire your own in.

## How to use

1. Add it: ivy grows on an example block. Change Plants, Reach, Leaves or Seed.
2. Wire your model's 3D Model into Climbs on, and both 3D Models into one 3D Scene. Set Reach and Leaf size to fit: they are in scene units.
3. Animate Growth from 0 to 1 to watch it spread. A Wear Mask in Where keeps it to the white places.

## In more detail

Ivy that creeps over a 3D model: stems start low, climb, turn round corners and over ledges, branch and carry leaves on both sides. Where takes a Wear Mask or a painted mask and keeps the plant to the white. Wire window glass into Keep off so no leaf reaches through it. Animate Growth to watch it spread. Its 3D Model output is only the plant: wire it into the same 3D Scene as the thing it climbs on.

## Settings

- **Growth**: 0 = nothing yet, 1 = fully grown. Animate it: the plant spreads without changing shape. Starts at 1. Goes from 0 to 1.
- **Plants**: How many start from the ground. They favour the front. Starts at 5. Goes from 1 to 40, whole numbers only.
- **Reach**: How far a stem gets from its root, in scene units. Starts at 1.5. Goes from 0.1 to 20.
- **Leaves**: How thick the leaves are. 0 = bare stems. Starts at 0.7. Goes from 0 to 1.
- **Leaf size**: Size of the large old leaves, in scene units. Starts at 0.08. Goes from 0.01 to 1.
- **Wander**: How much the stems twist about instead of climbing straight. Starts at 0.5. Goes from 0 to 1.
- **Branching**: How often a stem forks. Starts at 0.5. Goes from 0 to 1.
- **Leaf color**: A color, starting at #2e570d.
- **Stem color**: A color, starting at #4d3821.
- **Color variety**: How much the leaves differ from one another. Starts at 0.4. Goes from 0 to 1.
- **Seed**: Another plant with the same settings. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Hang** _(advanced)_: Loose shoots that let go at a ledge or stick out and droop. Starts at 0.35. Goes from 0 to 1.
- **Top is** _(advanced)_: The model’s top: the plant turns with the model. Straight up: it always climbs up in the scene. Choices: The model’s top; Straight up. Starts as The model’s top.
- **Triangle limit** _(advanced)_: Leaves are left out to stay under it. Starts at 250000. At least 10000.

## Wires in

- [Climbs on](../wires/model.md) _(optional)_: A real 3D model made of meshes.
- [Where](../wires/surface.md) _(optional)_: Which places of a 3D model are worn, dirty or overgrown (edges, corners, tops), worked out from its shape on whatever model it reaches.
- [Own leaf](../wires/model.md) _(optional)_: A real 3D model made of meshes.
- [Keep off](../wires/model.md) _(optional)_: A real 3D model made of meshes.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [3D Model](../wires/model.md): A real 3D model made of meshes.
- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [3D Scene](scene-3d.md)
- [Wear Mask](wear-mask.md)
- [Scatter on Surface](scatter-surface.md)

## See it working

These templates use it. Open one and press play.

- **Ivy on a wall** (template): Ivy creeping over a stone wall with a window. Animate Growth to watch it spread, or change the wall: the ivy finds its way over the new shape.
