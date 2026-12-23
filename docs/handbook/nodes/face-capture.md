# Face Capture

_Detect & Track_

Finds a face in a video or your live camera and follows blinks, smiles, mouth, brows, eyes and head turn. It shows the picture with a light outline on the face.

## How to use

1. Wire a video or a camera into Video or camera. An outline appears on the face. Face the camera with light on your face. For the lines alone on a see-through background, use the Face drawing output; Line color, Line width and Soft lines under Drawing change how they look.
2. If it shakes, raise Steady tracking. If it follows blinks or quick moves too late, lower it.
3. Press "Move a 3D character's face with this" to add a 3D Character that copies your face, or wire Face into the Face socket of a 3D Character yourself.
4. More than one face in the picture? Raise Faces.

## Needs to be wired

- **Video or camera** _(needed)_: The video or live camera to look for a face in.

## In more detail

Finds a face in a video or live camera and tells the nodes after it how it moves: blinks, smiles, an open mouth, raised brows, and how the head turns. Wire Face into a 3D Character to make its face move like yours. The node shows the picture with a light outline on the face.

## Settings

- **Faces**: How many faces to follow at once. Starts at 1. Goes from 1 to 4, whole numbers only.
- **Steady tracking**: Higher takes out the shaking but follows quick moves and blinks a little later. 0 is off. Starts at 0.5. Goes from 0 to 1.
- **Draw face**: Shows the outline on the picture. Turn off to see the plain picture; the Face output is the same either way. A switch, on to start with.
- **Line color**: The color of the face lines, on the picture and in the Face drawing output. A color, starting at #66f2e6.
- **Line width**: How thick the face lines are. 1 is normal. Starts at 1. Goes from 0.25 to 4.
- **Soft lines**: Makes the edges of the lines soft and blurry. 0 is crisp. This is only how the lines look; it does not change the tracking. Starts at 0. Goes from 0 to 1.
- **Strength**: Makes every expression bigger (above 1) or smaller (below 1). Use more if the character's face looks too calm. Starts at 1. Goes from 0 to 2.
- **Min confidence**: How sure the finder must be that it sees a face. Raise it if it finds faces that are not there; lower it if it misses real ones. Starts at 0.5. Goes from 0 to 1.
- **Hold picture** _(advanced)_: On a live source the picture waits a few frames for this tracker, so its result fits the movement. Off: the picture is never late and the result trails a little. A switch, on to start with.

## Wires in

- [Video or camera](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Face](../wires/face.md): Faces found in the picture, with their expressions.
- [Picture with face outline](../wires/image.md): A picture (one frame of a picture or video).
- [Face drawing](../wires/image.md): A picture (one frame of a picture or video).

## Known limitations

The turn of the head is measured, but not where the head is in the room.

The command line cannot run it: it finds no faces there.

## Connect next

- [3D Character](character-3d.md)
- [Body Pose](body-pose.md)
- [Camera In](camera-in.md)

## See it working

These templates use it. Open one and press play.

- **Face capture avatar** (template): A 3D character copies your face: blinks, smiles, an open mouth and how you turn your head. Face the camera with light on your face and press play. Swap the camera for a video to capture from a clip.
