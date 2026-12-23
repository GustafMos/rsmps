# Body Pose

_Detect & Track_

Finds a person in a video or your live camera and follows how they move, with no suits or markers. The node shows the picture with a stick figure on the person.

## How to use

1. Wire a video or a camera into Video or camera. A stick figure appears on the person. Stand back so your whole body is in the picture.
2. If it jumps about, raise Smoothing. If it lags behind quick moves, lower it.
3. Press "Move a 3D character with this" to add a 3D Character that copies the movement, or wire Body pose into the Pose socket of a 3D Character yourself.
4. More than one person? Raise People.

## Needs to be wired

- **Video or camera** _(needed)_: The video or live camera to look for a person in.

## In more detail

Finds a person in a video or live camera and tells the nodes after it where their head, arms, body and legs are, in 3D. Wire Body pose into a 3D Character to make it move like you. The node shows the picture with a stick figure drawn on the person.

## Settings

- **People**: How many people to follow at once. Starts at 1. Goes from 1 to 4, whole numbers only.
- **Smoothing**: Higher takes out the shaking but follows quick moves a little later. 0 is off. Starts at 0.5. Goes from 0 to 1.
- **Draw skeleton**: Shows the stick figure on the picture. Turn off to see the plain picture; the Body pose output is the same either way. A switch, on to start with.
- **Min confidence**: How sure the finder must be that it sees a person. Raise it if it finds people that are not there; lower it if it misses real ones. Starts at 0.5. Goes from 0 to 1.
- **Hold picture** _(advanced)_: On a live source the picture waits a few frames for this tracker, so its result fits the movement. Off: the picture is never late and the result trails a little. A switch, on to start with.

## Wires in

- [Video or camera](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Body pose](../wires/body.md): Body poses found in the picture (where the head, arms and legs are).
- [Picture with stick figure](../wires/image.md): A picture (one frame of a picture or video).

## Known limitations

Points that are hidden or out of the picture are guesses, such as the far arm when someone stands sideways.

It does not measure how far away the person is.

The command line cannot run it: it finds nobody there.

## Connect next

- [3D Character](character-3d.md)
- [Camera In](camera-in.md)
- [Face Tracker](detect-faces.md)

## See it working

These templates use it. Open one and press play.

- **Camera motion capture** (template): A 3D character copies your moves. Stand back so your whole body shows, press play, and move. Swap the camera for a video to capture from a clip.
