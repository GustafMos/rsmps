# Film Gauge

_Stylize_

The feel of a film format and its projector: Super 8, 16mm, Super 16, 35mm or 65mm. Softness, grain, gate weave, flicker, dust, scratches, dark corners and the rounded edge of the gate.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Gauge, Strength and Softness % in the panel until it looks right. Gauge: The smaller the film, the softer, grainier and shakier the picture. Custom shows every control.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

The feel of a film format and its projector: Super 8, 16mm, Super 16, 35mm or 65mm. Softness, grain, gate weave, flicker, dust, scratches, dark corners and the rounded edge of the gate. Use it after Film Emulation and Halation for a full film look.

## Settings

- **Gauge**: The smaller the film, the softer, grainier and shakier the picture. Custom shows every control. Choices: Super 8; 16mm; Super 16; 35mm; 65mm; Home movie; Lost reel; Custom. Starts as Super 8.
- **Strength**: Multiplies everything the gauge does. Starts at 1. Goes from 0 to 2.
- **Softness %**: Blur, percent of the picture width. Starts at 0.3. Goes from 0 to 2.
- **Grain**: Starts at 0.5. Goes from 0 to 1.5.
- **Grain size %**: Starts at 0.35. Goes from 0.03 to 1.5.
- **Gate weave %**: How far the frame wanders, percent of the picture width. Starts at 0.45. Goes from 0 to 4.
- **Flicker**: Starts at 0.1. Goes from 0 to 1.
- **Dust**: Starts at 0.45. Goes from 0 to 1.
- **Scratches**: Starts at 0.3. Goes from 0 to 1.
- **Dark corners**: Starts at 0.45. Goes from 0 to 1.
- **Gate edge** _(advanced)_: The soft, rounded black edge of the camera gate. A switch, on to start with.
- **Gate weave** _(advanced)_: Turn off when a Gate Weave node follows: that one moves the film in more detail (drift, frame jumps, tilt, slips). A switch, on to start with.
- **Animated**: Off: one frozen frame of film. A switch, on to start with.
- **Change every N** _(advanced)_: Grain, weave and dust change every N project frames. At 30 fps, 2 feels like film shot at 15 to 18 fps. Starts at 1. Goes from 1 to 6, whole numbers only.
- **Seed** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.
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

- [Gate Weave](gate-weave.md)
- [Light Leak](light-leak.md)
- [Film Grain](grain.md)

## See it working

These templates use it. Open one and press play.

- **Super 8 home movie** (template): Warm consumer film, a wide red halo, heavy grain, dust, an unsteady gate at 18 frames a second, a held camera and light leaks. Put your clip in place of the first node.
- **16mm documentary** (template): Black-and-white 16mm from the shoulder: classic 400 stock, a white halo, visible grain, a nervous camera and a gate that never sits still.
- **35mm cinema** (template): The quiet version: cinema daylight stock, the thin halo of 35mm, fine grain, a camera breathing on its tripod and a gate that is almost steady.
