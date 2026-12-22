# Camera Shake

_Transform_

The movement of a camera in real hands: slow wander, quick tremor, tilt and the bob of steps, with the motion blur a real shutter would record.

## How to use

1. Wire a picture into Image.
2. Change Look, Strength and Move % in the panel until it looks right. Look: Custom shows every control.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

The movement of a camera in real hands: slow wander, quick tremor, tilt and the bob of steps, with the motion blur a real shutter would record. From a breathing tripod to running, a long lens, a car ride or an earthquake.

## Settings

- **Look**: Custom shows every control. Choices: Tripod, breathing; Handheld, steady; Handheld; Shoulder camera; Walking; Running; Long lens; Car ride; Documentary, nervous; Earthquake; Custom. Starts as Handheld.
- **Strength**: Multiplies how far the camera moves and tilts. Starts at 1. Goes from 0 to 4.
- **Move %**: How far the frame wanders, percent of the picture width. Starts at 0.8. Goes from 0 to 10.
- **Tilt**: Starts at 0.45 degrees. Goes from 0 to 15.
- **Speed**: Turns per second of the slow wander. Hands: 0.4 to 1. Engines and long lenses: 2 and up. Starts at 0.7. Goes from 0.05 to 12.
- **Tremor**: Share of quick, small movement on top of the slow wander. Starts at 0.55. Goes from 0 to 0.95.
- **Step bob %**: Up and down with every step, percent of the picture width. Starts at 0. Goes from 0 to 6.
- **Steps per second**: Starts at 1.8. Goes from 0.2 to 12.
- **In and out %**: Slow drift toward and away from the subject. Starts at 0.3. Goes from 0 to 5.
- **Motion blur**: How long the shutter is open, as a share of the frame. 0.5 is the film standard (a 180 degree shutter). 0 = no blur. Starts at 0.5. Goes from 0 to 1.
- **Edges**: What happens where the moved picture does not reach the frame. Choices: Zoom in to fill; Mirror the edge; Repeat the edge; Transparent. Starts as Zoom in to fill.
- **Seed**: Another number, another take. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Red**: A switch, on to start with.
- **Green**: A switch, on to start with.
- **Blue**: A switch, on to start with.
- **Alpha**: A switch, on to start with.
- **Brightness from**: 0 to 1 = everything. 0 to 0.3 = only the shadows. 0.7 to 1 = only the highlights. Starts at 0. Goes from 0 to 1.
- **Brightness to**: 0 to 1 = everything. 0 to 0.3 = only the shadows. Starts at 1. Goes from 0 to 1.
- **Softness**: How gently the edge of the brightness range fades. Starts at 0.05. Goes from 0 to 0.5.
- **Invert**: Flip what is affected: the brightness range and the mask. A switch, off to start with.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Stabilize](stabilize.md)
- [Camera Tracker](track-camera.md)

## See it working

These templates use it. Open one and press play.

- **Replace a screen** (template): A picture sticks to a surface in a handheld clip. Swap the clip for your video, put the Planar Track corners on the screen and press Track.
- **Super 8 home movie** (template): Warm consumer film, a wide red halo, heavy grain, dust, an unsteady gate at 18 frames a second, a held camera and light leaks. Put your clip in place of the first node.
- **16mm documentary** (template): Black-and-white 16mm from the shoulder: classic 400 stock, a white halo, visible grain, a nervous camera and a gate that never sits still.
