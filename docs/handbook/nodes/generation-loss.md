# Generation Loss

_Filter_

Copies the picture through a worn tape, compressed video or photocopier again and again, so it gets worse and worse.

## How to use

1. Wire a picture into Image.
2. Pick a Medium: Tape, Compressed video or Photocopy.
3. Raise Generations to make more copies. More copies = more damage.
4. Change Seed for a different pattern of damage. Turn Shimmer on to let the damage flicker.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Copies the picture through a worn medium again and again (a tape, a compressed video or a photocopier). Every copy drifts the colors a little, smears the edges and adds the medium's own damage, so the picture gets worse the more copies you ask for.

## Settings

- **Medium**: Choices: Tape; Compressed video; Photocopy. Starts as Tape.
- **Generations**: How many times it is copied. Starts at 8. Goes from 1 to 30, whole numbers only.
- **Damage**: How much damage each copy adds. Starts at 1. Goes from 0 to 2.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Shimmer**: The damage changes every frame instead of staying put. It repeats with the loop. A switch, off to start with.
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

- [Compression Artifacts](compression-artifacts.md)
- [Analog Video](analog-video.md)
- [Chroma Smear](chroma-smear.md)
- [Carrier Loss](carrier-loss.md)

## See it working

These templates use it. Open one and press play.

- **Tape Decay Loop** (template): A moving picture copied again and again, then played on a worn analog tape with wrong colors. Loops exactly. Swap in your own video.
