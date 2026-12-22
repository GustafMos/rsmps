# Jelly 3D

_Generate_

Turns a 3D Model into jelly: it drops, squashes, wobbles and settles. Glass stays glass and metal stays metal.

## How to use

1. Wire one or more 3D Models into this node and press play: they drop onto the floor and wobble. Or press "Soft model" on a 3D Object, 3D Modeler or Sculpt 3D to do it in one step.
2. Raise Softness for a floppier body and Wobble to make it keep shaking longer. Drop height is how far it falls.
3. Movement "Held at the base" keeps the bottom where the model is; move or spin the model and the rest follows softly. Push gives it a shove at the start.
4. Wire the 3D Model output into a 3D Scene. Wire other models into Lands on to have it fall onto them.

## Needs to be wired

- **3D Model** _(needed)_: Wire a 3D Model in.

## In more detail

Makes a 3D Model soft: it falls, squashes, wobbles and comes to rest, keeping its Materials. All the parts of the model move as one thing.

## Settings

- **Movement**: Drop: it falls and lands. Held at the base: the bottom stays where the model is and the rest wobbles. Choices: Drop; Held at the base. Starts as Drop.
- **Softness**: 0 = firm rubber, 1 = very floppy. Starts at 0.5. Goes from 0 to 1.
- **Wobble**: How long it keeps wobbling. Starts at 0.6. Goes from 0 to 1.
- **Drop height**: How far above its own place it starts. Starts at 0.6. Goes from 0 to 5.
- **Push**: A sideways shove at the start, so it moves at once. Starts at 0.5. Goes from 0 to 1.
- **Floor**: A switch, on to start with.
- **Floor at its base**: The floor is at the lowest point of the model. A switch, on to start with.
- **Floor height**: Starts at 0. Goes from -10 to 10.
- **Gravity** _(advanced)_: 1 = normal, 0 = floating. Starts at 1. Goes from 0 to 3.
- **Detail** _(advanced)_: Cells along the longest side. More bends in more places and takes longer. Starts at 7. Goes from 4 to 12, whole numbers only.

## Wires in

- [3D Model](../wires/model.md) _(needed)_: A real 3D model made of meshes. Takes several wires.
- [Lands on](../wires/model.md) _(optional)_: A real 3D model made of meshes. Takes several wires.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [3D Model](../wires/model.md): A real 3D model made of meshes.
- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [3D Scene](scene-3d.md)
- [3D Modeler](modeler-3d.md)
- [3D Object](object-3d.md)
- [Sculpt 3D](sculpt-3d.md)
- [Cloth](cloth.md)
