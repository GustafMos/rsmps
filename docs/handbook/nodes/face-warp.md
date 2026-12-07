# Face Warp

_Detect & Track_

Makes funny face distortions, like the big-eyes and swirl filters in selfie apps, on every face found in the picture.

## How to use

1. Wire your picture into Picture.
2. Add Detect Faces, wire the same picture into it, then wire its Faces into Faces.
3. Pick an Effect. Turn Strength up for more, and Size to cover more of the face.

## Needs to be wired

- **Picture** _(needed)_: The picture with faces in it.
- **Faces** _(needed)_: Where the faces are: they come from Detect Faces.

## In more detail

Funny face filters: blow up the eyes or mouth, shrink or swell the whole face, stretch, squish or swirl it. It warps every face that Detect Faces found, and leaves the rest of the picture alone.

## Settings

- **Effect**: Choices: Big eyes (Blows up each eye, like a cartoon); Big mouth (Blows up the mouth); Tiny face (Pinches the whole face toward its middle, so it looks tiny and far away); Big head (Swells the whole face like a balloon); Stretch (Makes the face taller and longer); Squish (Makes the face wider and shorter); Swirl (Twists the face around the nose). Starts as Big eyes.
- **Strength**: How much the face is changed. 0 changes nothing. Starts at 0.5. Goes from 0 to 1.
- **Size**: How much of the face is affected. Bigger reaches further around it. Starts at 1. Goes from 0.3 to 3.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Faces](../wires/regions.md) _(needed)_: Areas found in the picture (such as faces or objects), each with a box.
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Detect Faces](detect-faces.md)
- [Stamp On Regions](region-stamp.md)
- [Effects On Regions](region-fx.md)

## See it working

These templates use it. Open one and press play.

- **Face filter (big eyes)** (template): Finds every face in your photo or clip and blows up the eyes, like a selfie-app filter. Pick other effects in Face Warp.
