# 3D Character

_Generate_

Shows a 3D character and makes it move the way a person moves in front of a camera or in a video.

## How to use

1. Add this node: a grey mannequin appears straight away. Wire a Body Pose into "Body pose" and give that Body Pose your camera or a video, and the mannequin copies you. With "Mirror" on (like a selfie), raising your right hand raises the hand on the same side of the screen.
2. Wire a Face Capture into "Face" to copy blinking, mouth, smile and head turn (best with avatar files that have face shapes, such as most .vrm avatars). Wire a Ragdoll into "Ragdoll" and from its start time the character goes limp and falls. Wire a Walker's Motion into "Motion" and the character stands where the Walker is, facing the way it walks.
3. To use your own character, pick a rigged .glb or .vrm file in "Character".
4. 3D Model: the real posed body as one 3D Model wire. Press Put in a 3D Scene to draw it with other models. Solid: a rounded stand-in of the body that follows the pose, for 3D Boolean and other solid nodes.

## In more detail

A 3D character with bones that copies the movement of a body found in a camera or a video, and the face of a Face Capture (eyes, mouth, brows, head turn). Starts as a plain mannequin with a simple face; choose your own rigged .glb or .vrm file to use another character. Without a Body Pose or Face Capture it plays the animation inside the file, if there is one.

## Settings

- **Character**: A rigged .glb or .vrm file. Empty = the built-in mannequin. Your own files: drop them on the node or choose them here.
- **Mirror**: Like a selfie. On: raise your right hand (or wink your right eye) and the character does it on the same side of the screen. Off: the character copies you as someone looking at you would see you. A switch, on to start with.
- **Person**: Which of the people found in the picture the character copies. Starts at 1. Goes from 1 to 4, whole numbers only.
- **Which face**: Which of the faces found in the picture the character copies. Starts at 1. Goes from 1 to 4, whole numbers only.
- **Play animation**: When no Body Pose is wired and the file has animations, play one of them over and over. A wired Body Pose always wins. A switch, on to start with.
- **Animation number**: Which animation of the file to play (1 = the first). Starts at 1. Goes from 1 to 64, whole numbers only.
- **Face the way ahead** _(advanced)_: With a Motion wired: the character faces where it is going. Off: turned the other way round. A switch, on to start with.
- **Correct size** _(advanced)_: Some files keep the body in centimetres and the bones in metres, and came out about 100 times too small. On: such a character gets its real size. Other files are not changed. A switch, on to start with.
- **Move X**: Scene units. Starts at 0. Goes from -20 to 20.
- **Move Y**: Up is positive. Starts at 0. Goes from -20 to 20.
- **Move Z**: Away from the camera is positive. Starts at 0. Goes from -20 to 20.
- **Size**: Starts at 1. Goes from 0.01 to 20.
- **Turn**: Turn the character around. The body pose already turns it, this adds to that. Starts at 0 degrees. Goes from -360 to 360.
- **Shading** _(advanced)_: Choices: Smooth; Flat; Unlit. Starts as Smooth.
- **Color** _(advanced)_: Choices: As in the file; Tint the file’s colors; One flat color. Starts as As in the file.
- **Tint / color**: A color, starting at #5999f2.
- **Bone** _(advanced)_: Which bone the Bone motion output follows. Choices: Hips; Belly; Chest; Head; Left hand; Right hand; Left foot; Right foot. Starts as Chest.
- **Light azimuth** _(advanced)_: Left to right. A wired Camera brings its own light. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Built-in camera** _(advanced)_: Choices: Perspective; Orthographic. Starts as Perspective.
- **Perspective** _(advanced)_: Starts at 30 degrees. Goes from 5 to 90.
- **Frame X** _(advanced)_: Ignored when a Camera is wired in. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame Y** _(advanced)_: Position in the frame (built-in camera only). Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 2.
- **Frame size** _(advanced)_: Fraction of the frame’s shorter side. Ignored when a Camera is wired in. Starts at 0.85 of the picture size (0 to 1). Goes from 0.02 to 4.

## Wires in

- [Body pose](../wires/body.md) _(optional)_: Body poses found in the picture (where the head, arms and legs are).
- [Face](../wires/face.md) _(optional)_: Faces found in the picture, with their expressions.
- [Ragdoll](../wires/ragdoll.md) _(optional)_: When a 3D character goes limp and how hard it is knocked.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Motion](../wires/motion.md) _(optional)_: Where a 3D object is and how it is turned (position, rotation, size).
- [Body parts](../wires/model.md) _(optional)_: A real 3D model made of meshes.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Solid](../wires/sdf.md): A solid 3D shape made from math (it can be combined and carved).
- [3D Model](../wires/model.md): A real 3D model made of meshes.
- [Bone motion](../wires/motion.md): Where a 3D object is and how it is turned (position, rotation, size).
- [Left foot](../wires/motion.md): Where a 3D object is and how it is turned (position, rotation, size).
- [Right foot](../wires/motion.md): Where a 3D object is and how it is turned (position, rotation, size).

## Known limitations

A file needs a human skeleton (hips, arms and legs) to copy a body pose.

Draco or meshopt compressed files, and files with separate .bin or picture files, are not supported. Export as one .glb.

Only rotations are copied from a body pose: the character stays in place.

## Connect next

- [3D Object](object-3d.md)
- [3D Camera](camera.md)

## See it working

These templates use it. Open one and press play.

- **Crumbling Statue** (template): A stone figure made of points stands for a second, then crumbles into a pile of sand. Swap the figure for any 3D object.
- **Three-point light** (template): A character on a floor lit by a warm Key, a cool Fill and a Rim light from behind. Tap a lamp on the picture and drag it, also behind the figure.
- **Camera motion capture** (template): A 3D character copies your moves. Stand back so your whole body shows, press play, and move. Swap the camera for a video to capture from a clip.
