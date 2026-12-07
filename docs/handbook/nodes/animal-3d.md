# 3D Animal

_Generate_

Shows a 3D cat or dog that walks on the spot, or copies the moves of a real animal in a video, your camera or a picture.

## How to use

1. Add this node: a ginger cat starts walking on the spot straight away. Pick Cat or Dog in "Animal", and change its "Color".
2. To copy a real animal, wire an Animal Pose into "Animal pose" and give that Animal Pose a video, camera or picture of a cat or dog. It copies the pose as the camera sees it, like a puppet. A picture is flat, so depth is guessed; it works best seen from the side.
3. If a leg or the head is hard to see, that part rests in a neutral pose instead of guessing. With several animals in the picture, "Which animal" picks the one to copy.
4. 3D Model: the real posed animal as one 3D Model wire. Press Put in a 3D Scene to draw it together with other models.

## In more detail

A 3D cat or dog with bones. It walks on the spot by itself, and when you wire in an Animal Pose it copies the moves of a real animal in a video, camera or picture, like a puppet seen from the side.

## Settings

- **Animal**: A cat is smaller with pointy ears and a long tail. A dog has longer legs and a longer nose. Choices: Cat; Dog. Starts as Cat.
- **Color**: The color of its fur. Paws and nose are a lighter tone of it. A color, starting at #db8033.
- **Which animal**: Which of the animals found in the picture the 3D animal copies (1 = the first). Starts at 1. Goes from 1 to 4, whole numbers only.
- **Move X**: Scene units. Starts at 0. Goes from -20 to 20.
- **Move Y**: Up is positive. Starts at 0. Goes from -20 to 20.
- **Move Z**: Away from the camera is positive. Starts at 0. Goes from -20 to 20.
- **Size**: Starts at 1. Goes from 0.01 to 20.
- **Turn**: Turn the animal around. The pose already turns it to face the way the real animal faces, this adds to that. Starts at 0 degrees. Goes from -360 to 360.
- **Shading** _(advanced)_: Choices: Smooth; Flat; Unlit. Starts as Smooth.
- **Light azimuth** _(advanced)_: Left to right. A wired Camera brings its own light. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Built-in camera** _(advanced)_: Choices: Perspective; Orthographic. Starts as Perspective.
- **Perspective** _(advanced)_: Starts at 30 degrees. Goes from 5 to 90.
- **Frame X** _(advanced)_: Ignored when a Camera is wired in. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame Y** _(advanced)_: Position in the frame (built-in camera only). Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame size** _(advanced)_: Fraction of the frame’s shorter side. Ignored when a Camera is wired in. Starts at 0.85 of the picture size (0 to 1). Goes from 0.02 to 3.

## Wires in

- [Animal pose](../wires/animal.md) _(optional)_: Animal poses found in the picture (where the head, legs and tail are), for a 3D Animal to copy.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Connect next

- [Animal Pose](animal-pose.md)
- [3D Character](character-3d.md)
- [3D Object](object-3d.md)
- [3D Camera](camera.md)

## See it working

These templates use it. Open one and press play.

- **Cat copies a cat** (template): A 3D cat copies the moves of a real cat or dog. Drop your own cat video or photo on the Media In node.
