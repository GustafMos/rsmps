# 3D Scene

_Generate_

Draws several 3D models together, in one picture, as real 3D: a model in front hides the one behind it.

## How to use

1. On a 3D Object, 3D Character, 3D Modeler, Flag, Cape or Cloth, press Put in a 3D Scene. It adds this node and wires the model in for you. (By hand: turn on the 3D Model output of that node and wire it into 3D Models.)
2. Add more models with + add model, or press Put in a 3D Scene on another node. Each keeps its own place, size and turn: move it on its own node.
3. Wire a Camera into Camera to look from somewhere else. Without one, the picture frames all the models for you. Wire a Sky into Sky to light the models from all around and give shiny ones something to reflect.
4. Set the light here (turn on Shadows for real shadows between the models). It lights every model in the scene the same (with a Sky it acts as an extra sun). For depth of field, wire the Depth output into Depth Convert and that into the Depth input of Lens Blur.

## Needs to be wired

- **3D Models** _(needed)_: Wire the 3D Model output of a 3D Object, 3D Character or 3D Modeler in.

## In more detail

Puts several 3D models in one picture so they hide behind each other correctly. Wire the 3D Model output of 3D Objects, 3D Characters and 3D Modelers into it.

## Settings

- **Frame X**: Ignored when a Camera is wired in. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame Y**: Position in the frame (built-in camera only). Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame size**: How much of the frame all the models fill together. Ignored when a Camera is wired in. Starts at 0.8 of the picture size (0 to 1). Goes from 0.02 to 3.
- **Built-in camera**: Choices: Perspective; Orthographic. Starts as Perspective.
- **Perspective**: Higher = camera closer, stronger perspective. Starts at 30 degrees. Goes from 5 to 90.
- **Sky behind**: Only used when a Sky is wired in: shows it as the background. Turn off to keep the background see-through. A switch, on to start with.
- **Light azimuth** _(advanced)_: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Shininess** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Highlight focus** _(advanced)_: Starts at 32. Goes from 2 to 256.
- **Cel shading** _(advanced)_: Posterises the light into a few flat bands. Great for pixel art. A switch, off to start with.
- **Shading bands** _(advanced)_: Starts at 3. Goes from 2 to 8, whole numbers only.
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera with "Match the room's light"), use it instead of the light below. No effect with other cameras. A switch, on to start with.
- **Shadows**: Real shadows from the light: models shadow each other and themselves, and fall on a model used as the floor. Turn on for a table under a donut. A switch, off to start with.
- **Shadow softness** _(advanced)_: How blurry the edge of the shadows is. Starts at 0.5. Goes from 0 to 1.
- **Ground shadow** _(advanced)_: The object casts a shadow on an invisible floor under it. Over a photo or the AR camera it darkens the real floor. A switch, off to start with.
- **Shadow strength** _(advanced)_: 0 = no shadow, 1 = fully black. Starts at 0.6. Goes from 0 to 1.
- **Shadow softness** _(advanced)_: Sharp to very soft edge. Starts at 0.35. Goes from 0 to 1.
- **Ground height** _(advanced)_: 0 puts the floor at the lowest point of the object (in AR: on the surface you placed it on). Positive raises it, negative lowers it. Starts at 0. Goes from -10 to 10.

## Wires in

- [3D Models](../wires/model.md) _(optional)_: A real 3D model made of meshes. Takes several wires.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Sky light](../wires/sky.md) _(optional)_: A sky and its light.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Depth](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Sky](sky.md)
- [3D Object](object-3d.md)
- [3D Character](character-3d.md)
- [3D Modeler](modeler-3d.md)
- [3D Camera](camera.md)
- [Depth Convert](depth-convert.md)
- [Lens Blur](lens-blur.md)

## See it working

These templates use it. Open one and press play.

- **Donut with sprinkles** (template): A lumpy dough ring with pink icing, sprinkles on top, a plate, soft studio light and a blurred background. Change the colors and counts.
- **Liquid in a scene** (template): Water pours onto a floor next to a ball, with a sky and a camera, all drawn together in one 3D Scene. Move the Camera to look around, or change the Liquid look and Position.
- **Fly-through camera** (template): A camera flies down a straight route past some 3D objects, looking ahead as it goes, and comes back. Change the route on 3D Path, or the objects in each 3D Object.
