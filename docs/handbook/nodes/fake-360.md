# Fake 360

_Transform_

Fakes a 360 degree panorama from one or two ordinary pictures, for example the front and back camera of a phone.

## How to use

1. Wire the front picture into Front.
2. Wire the back picture into Back if you have one.
3. Pick how it is shown: a 2:1 panorama, a tiny planet or a look-around view.
4. In Look around, drag on the picture with the middle mouse button to look about. On a phone, press Orbit view first.

## Needs to be wired

- **Front** _(needed)_: The main picture. The panorama is built around it.

## In more detail

Fakes a 360 degree panorama from one or two ordinary pictures, for example a phone front and back camera. It is a fake: real pixels only exist where the cameras looked, and the rest is filled in by stretching, mirroring or blurring the edges. Shows it as a 2:1 panorama, a tiny planet or a look-around view.

## Settings

- **Front view**: How wide the front camera sees, left to right. A phone is about 80, an ultrawide about 120. Starts at 80 degrees. Goes from 30 to 170.
- **Back view**: How wide the back camera sees. With no Back picture the front picture is used again. Starts at 80 degrees. Goes from 30 to 170.
- **Fill gaps**: What shows where no camera looked. Stretch edges: the picture edge smeared round. Mirror: the picture reflected again and again. Blur out: smeared edge, softer the further away. Blend both: a lightly blurred stretch, front and back fills crossfaded over a wide seam. Choices: Stretch edges; Mirror; Blur out; Blend both. Starts as Mirror.
- **Seam softness**: How wide the soft crossfade is between the front fill and the back fill, where they meet at the sides. Starts at 20 degrees. Goes from 0 to 90.
- **Turn**: Turns the whole panorama round. Wire a number here to spin it. Starts at 0 degrees. Goes from -180 to 180.
- **Tilt**: Tips the whole sphere up or down. Starts at 0 degrees. Goes from -90 to 90.
- **Flip back**: Mirrors the back picture left to right. A selfie camera picture is mirrored, so leave this on for it. A switch, on to start with.
- **Output**: Choices: 360 panorama 2:1; Tiny planet; Look around. Starts as 360 panorama 2:1.
- **Planet zoom**: Starts at 1. Goes from 0.25 to 4.
- **Look turn**: Which way the look-around camera faces, left and right. Wire phone motion here. Starts at 0 degrees. Goes from -180 to 180.
- **Look tilt**: Which way it faces, up and down. Starts at 0 degrees. Goes from -90 to 90.
- **Look view angle**: How wide the look-around camera sees. Starts at 90 degrees. Goes from 20 to 150.

## Wires in

- [Front](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Back](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Sweep 360](sweep-360.md)
- [Stabilize](stabilize.md)
