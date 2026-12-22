# Sweep 360

_Time_

Paints a live camera picture into a 360 panorama while you turn the phone.

## How to use

1. Wire the camera picture into Image.
2. Wire Phone Motion Yaw, Pitch and Roll into the Yaw, Pitch and Roll settings (Phone Motion with Sensors from: This device).
3. Turn slowly: the part in view is live and what you painted earlier stays.
4. With Output: Look around, drag on the picture with the middle mouse button to look about. On a phone, press Orbit view first.

## Needs to be wired

- **Image** _(needed)_: The live camera picture.

## In more detail

Paints a live camera picture into a 360 panorama as you turn, like a photo sphere. Wire the camera picture and the phone's Yaw, Pitch and Roll (Phone Motion with Sensors from: This device). The part in view is live and everything painted earlier stays. It relies on the phone's motion sensors, so it drifts over time and seams are only as good as the sensors. Only the area currently pointed at is live, the rest is an old snapshot. The canvas is built frame by frame, so jumping in time starts it empty.

## Settings

- **Yaw**: Which way the camera points, left and right. Turning right is positive. Wire Phone Motion Yaw here. Starts at 0 degrees. At least -100000.
- **Pitch**: Looking up is positive. Wire Phone Motion Pitch here. Starts at 0 degrees. At least -100000.
- **Roll**: Tilting the phone clockwise is positive. Wire Phone Motion Roll here. Starts at 0 degrees. At least -100000.
- **View angle**: How wide the camera sees, left to right. Phones are about 65 to 80, an ultrawide about 120. A wrong value makes the patches pile up or leave gaps. Starts at 70 degrees. Goes from 20 to 170.
- **Edge softness**: How far in from the picture edge the paint fades out, so strokes blend. 0 is a hard edge. Starts at 0.15. Goes from 0 to 1.
- **Paint**: Always: the part in view is live and replaces what was there. Only new areas: paints just where nothing was painted yet, so earlier snapshots stay. Paused: nothing changes. Choices: Always; Only new areas; Paused. Starts as Always.
- **Fade old**: Percent of the canvas that fades back to the Empty look every second where it is not being painted. 0 keeps everything forever. Starts at 0. Goes from 0 to 100.
- **Empty look**: What unpainted areas show. Blurred fill: a very soft, low resolution blur of what is painted so far. Choices: Black; Transparent; Blurred fill. Starts as Black.
- **Clear**: Wipes the canvas on every frame while this is above 0. Wire a tap or a button here, or set 1 and back to 0. Starts at 0. Goes from 0 to 1.
- **Mirror picture** _(advanced)_: Flips the camera picture left to right before painting. Turn on for the selfie camera. A switch, off to start with.
- **Canvas height** _(advanced)_: Size of the panorama canvas, height by width. Larger is sharper and uses more memory. Changing it empties the canvas. Choices: 512 x 1024; 1024 x 2048; 2048 x 4096. Starts as 1024 x 2048.
- **Output**: Follow phone looks at the canvas the way the phone points, with a wider view, so the live picture is seen surrounded by what was painted before. Choices: 360 panorama 2:1; Tiny planet; Look around; Follow phone. Starts as 360 panorama 2:1.
- **Planet zoom**: Starts at 1. Goes from 0.25 to 4.
- **Look turn** _(advanced)_: Which way the look-around camera faces, left and right. Starts at 0 degrees. Goes from -180 to 180.
- **Look tilt** _(advanced)_: Which way it faces, up and down. Starts at 0 degrees. Goes from -90 to 90.
- **Look view angle** _(advanced)_: How wide the look-around view sees. For Follow phone use more than View angle to see the surroundings. Starts at 110 degrees. Goes from 20 to 150.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Fake 360](fake-360.md)
- [Phone Motion](phone-motion.md)
