# Face Tracker

_Detect & Track_

Finds faces in a photo, a video or your live camera. Look at this node to see the boxes and the five dots (eyes, nose, mouth) it found.

## How to use

1. Wire a picture, video or camera into Picture. The node shows the picture with a box on every face.
2. If a face is missed, raise Sensitivity. If it boxes things that are not faces, lower it.
3. Wire Faces into Effects On Regions (blur or pixelate faces), Stamp On Regions (emoji on faces) or Face Warp.
4. For a steady box on a moving face, wire Faces through Track first. For a soft oval instead, turn on Face mask and wire it into the Mask socket of any effect.

## Needs to be wired

- **Picture** _(needed)_: The picture, video or camera to look for faces in.

## In more detail

Finds the faces in a picture or live camera, and tells the nodes after it where each face, eye, nose and mouth is. Wire Faces into Effects On Regions to blur or pixelate faces, Stamp On Regions to put an emoji on them, or Face Warp.

## Settings

- **Sensitivity**: Higher finds more faces (and sometimes things that are not faces). Lower is stricter. Starts at 0.5. Goes from 0 to 1.
- **Most faces**: Keeps the clearest faces only. Starts at 8. Goes from 1 to 64, whole numbers only.
- **Face mask**: Adds a Face mask output: a soft oval over every face, to use as the Mask of any effect. A switch, off to start with.
- **Feather**: How soft the edge of the oval is, as a share of the face size. Starts at 0.25. Goes from 0 to 1.
- **Hold picture** _(advanced)_: On a live source the picture waits a few frames for this tracker, so its result fits the movement. Off: the picture is never late and the result trails a little. A switch, on to start with.

## Wires in

- [Picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Faces](../wires/regions.md): Areas found in the picture (such as faces or objects), each with a box.
- [Face mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).
- [Picture with faces](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Effects On Regions](region-fx.md)
- [Stamp On Regions](region-stamp.md)
- [Tracker](track.md)
- [Filter Regions](region-filter.md)

## See it working

These templates use it. Open one and press play.

- **Face filter (big eyes)** (template): Finds every face in your photo or clip and blows up the eyes, like a selfie-app filter. Pick other effects in Face Warp.
