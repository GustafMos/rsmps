# Image to Mask

_Composite_

Use one channel of an image (brightness, alpha, red, green or blue) as a mask.

## How to use

1. Wire a picture into Image.
2. Change Channel and Invert in the panel until it does what you want.
3. Use the Mask output: wire it into the Mask socket of an effect to limit where it works.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Channel**: Choices: Brightness; Alpha; Red; Green; Blue. Starts as Brightness.
- **Invert**: A switch, off to start with.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Alpha to Mask](alpha-to-mask.md)
- [Cutout](cutout.md)
- [Set Alpha](set-alpha.md)

## See it working

These templates use it. Open one and press play.

- **Melting Sun** (template): A glowing sun drips and melts into a warm, fading trail. Loops exactly. Swap the sun for your own picture.
- **Frozen in space** (template): A cube glides across a 3D room filmed by a slowly moving camera and leaves cube statues standing in the room behind it. Press play, then swap the cube for your own video.
