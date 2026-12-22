# Match Move

_Transform_

Makes a picture or a mask follow a surface in a video.

## How to use

1. Add Planar Track after the video and press Track.
2. Wire its Plane into Plane, and a picture or a mask into Picture or Mask.
3. Merge the result over the video.

## Needs to be wired

- **Plane** _(needed)_: From Planar Track.

## In more detail

Sticks a picture or a mask to a surface that Planar Track followed: replace a screen, put a sign on a wall, make a mask move with a surface, or flatten the surface into a straight-on picture.

## Settings

- **Mode**: Fill the surface pins the whole picture into the tracked quad. As drawn keeps the picture where you laid it out on the reference frame and moves it with the surface (a mask always does this). Flatten takes the picture as the video and shows what is inside the quad seen face-on. Choices: Fill the surface; As drawn; Flatten. Starts as Fill the surface.
- **Soften** _(advanced)_: Soft edge of the pinned picture. 1 is a clean, smooth edge; 0 is a hard stair-stepped edge. Starts at 1 pixels. Goes from 0 to 200.
- **Motion blur** _(advanced)_: Blurs along the movement of the surface, like a camera shutter. A switch, off to start with.
- **Shutter** _(advanced)_: Part of the time to the next frame that the shutter is open. Starts at 0.5. Goes from 0 to 1.

## Wires in

- [Picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Plane](../wires/plane.md) _(optional)_: Where a flat surface (a screen, a wall) is in a video frame, from Planar Track.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Planar Track](planar-track.md)
- [Corner Pin](corner-pin.md)
- [Merge](merge.md)

## See it working

These templates use it. Open one and press play.

- **Replace a screen** (template): A picture sticks to a surface in a handheld clip. Swap the clip for your video, put the Planar Track corners on the screen and press Track.
