# Footprints

_Generate_

Leaves a print each time a foot comes down, and they stay.

## How to use

1. Wire a 3D Character's Left foot and Right foot into Left foot and Right foot (the character needs a Motion to walk somewhere).
2. Wire the ground into Surface, then wire 3D Model into a 3D Scene together with the ground and the character.
3. Size and Color change the print. Wire a flat model into Print to use your own shape. Drag marks draws where a foot slides on the ground, as with a limp.

## Needs to be wired

- **Left foot** _(needed)_: Wire the Left foot of a 3D Character in.

## In more detail

Prints left where feet have stood, and drag marks where a foot scrapes along: for snow, sand or mud. Wire the Left foot and Right foot of a 3D Character into it, and the ground into Surface.

## Settings

- **Size**: Size of the person: 1 = 1.75 m tall. Starts at 1. Goes from 0.05 to 20.
- **Color**: The shade inside a print. A dark blue-grey reads as a dent in snow. A color, starting at #242e47.
- **Drag marks**: Marks where a foot slides along the ground, as a limping one does. A switch, on to start with.
- **Floor height** _(advanced)_: The ground where no Surface is wired. Starts at 0. Goes from -100 to 100.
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

- [Left foot](../wires/motion.md) _(optional)_: Where a 3D object is and how it is turned (position, rotation, size).
- [Right foot](../wires/motion.md) _(optional)_: Where a 3D object is and how it is turned (position, rotation, size).
- [Surface](../wires/model.md) _(optional)_: A real 3D model made of meshes.
- [Print](../wires/model.md) _(optional)_: A real 3D model made of meshes.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Connect next

- [3D Character](character-3d.md)
- [Action Sequence](action-sequence.md)
- [Drip Trail](drips.md)
- [3D Scene](scene-3d.md)
