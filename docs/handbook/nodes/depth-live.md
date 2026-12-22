# Live Depth

_Composite_

Shows how near everything in your camera or playing video is, live: white is near, black is far.

## How to use

1. Wire a camera or a video into Video or camera. The depth appears right away.
2. Speed is Automatic: Fast on a phone, Medium on a computer. Detailed shows finer shapes.
3. Wire Depth or Mask into the effect that should follow distance. Raise Steadiness if it shimmers.
4. Exporting a finished video file? AI Depth gives steadier depth for that.

## Needs to be wired

- **Video or camera** _(needed)_: The video or live camera to measure.

## In more detail

A depth map of your live camera or a playing video (white = near) that keeps up live, with nothing to press. It runs a neural model on your own device, nothing is uploaded, and needs the same 50 MB download as AI Depth (Plugins, AI models). For a finished video file that you will export, AI Depth gives steadier depth: Live Depth is for cameras and playing live.

## Settings

- **Speed**: Automatic picks Fast on a phone and Medium on a computer. Fast follows movement most closely; Detailed finds finer shapes but updates less often. Choices: Automatic; Fast; Medium; Detailed. Starts as Automatic.
- **Steadiness**: Calms flicker where nothing moves. Higher is calmer; slow, small changes then settle a little later. Starts at 0.5. Goes from 0 to 1.
- **Edge snap**: Moves the soft edges of the depth onto the edges of the picture. 0 is off, and a little faster. Starts at 0.5. Goes from 0 to 1.
- **Hold picture** _(advanced)_: On a live source the picture waits a few frames for this tracker, so its result fits the movement. Off: the picture is never late and the result trails a little. A switch, on to start with.
- **Near level** _(advanced)_: Output value of the nearest depth. Move both levels toward each other for a shallower scene. Starts at 1. Goes from 0 to 1.
- **Far level** _(advanced)_: Output value of the farthest depth. Starts at 0. Goes from 0 to 1.
- **Invert** _(advanced)_: Black = near. A switch, off to start with.

## Wires in

- [Video or camera](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Depth](../wires/image.md): A picture (one frame of a picture or video).
- [Preview](../wires/image.md): A picture (one frame of a picture or video).
- [Mask (near = white)](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [AI Depth](depth-ai.md)
- [Depth Slice](depth-slice.md)
- [Person Mask](person-mask.md)

## See it working

These templates use it. Open one and press play.

- **Rain on your camera** (template): It rains in your room: drops splash on you and the floor and pass behind you, using live depth. Allow the camera and press play.
- **Smoke portrait** (template): You, made of smoke in 3D, live: drag Turn to look around yourself and set the light and the wind. Move Farthest until only you are left. Allow the camera and press play.
- **Relight a video** (template): New light on your camera or your own video, with shadows and glow from depth. Allow the camera and press play, then select the Light and move it around.
