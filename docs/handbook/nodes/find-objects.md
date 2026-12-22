# Object Detection

_Detect & Track_

Finds the everyday things in a video or live camera (people, cups, bowls, food, animals...) and gives each one a box, a name and its outline.

## How to use

1. Wire a video or camera into Video or camera. Found things are tinted and named.
2. Wire Objects into Track, then Effects On Regions, to give each thing its own look.

## Needs to be wired

- **Video or camera** _(needed)_: The video or live camera to look for things in.

## In more detail

Finds the everyday things in a video or live camera (people, cups, bowls, food, animals...) and gives each one a box, a name and its real outline. Wire Objects into Track, Effects On Regions or Region Overlay.

## Settings

- **How sure**: How sure the finder must be about a thing. Raise it if it finds things that are not there; lower it if it misses real ones. Starts at 0.4. Goes from 0 to 1.
- **Look for**: Names to keep, separated by commas: "person, bowl". Empty finds everything it knows (80 everyday kinds of things). Text.
- **At most** _(advanced)_: The most things to follow at once. Starts at 20. Goes from 1 to 64, whole numbers only.
- **Smallest size** _(advanced)_: Ignore things smaller than this share of the picture. Starts at 2 percent. Goes from 0 to 50.
- **Hold picture** _(advanced)_: On a live source the picture waits a few frames for this tracker, so its result fits the movement. Off: the picture is never late and the result trails a little. A switch, on to start with.

## Wires in

- [Video or camera](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Objects](../wires/regions.md): Areas found in the picture (such as faces or objects), each with a box.
- [All shapes](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).
- [Picture](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Tracker](track.md)
- [Effects On Regions](region-fx.md)
- [Region Overlay](region-overlay.md)
- [Regions To Mask](regions-to-mask.md)
- [Blob Tracker](detect-blobs.md)
- [Animal Pose](animal-pose.md)

## See it working

These templates use it. Open one and press play.

- **Every thing its own look** (template): Colorful shapes drift across a dark picture and every one gets its own effect and a name tag, even as it moves. Swap the shapes for a camera or video to do it to real things.
