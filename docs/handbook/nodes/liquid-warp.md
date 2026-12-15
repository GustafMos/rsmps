# Liquid Warp

_Filter_

Melts the picture into flowing swirls: from a gentle underwater wobble to marbled paper and oil on water. The flow loops.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Look, Amount and Swirl count in the panel until it looks right. Amount: How far the picture is pushed, as a share of its height.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Look**: Choices: Under water; Melting; Marble; Acid trip; Custom. Starts as Marble.
- **Amount**: How far the picture is pushed, as a share of its height. Starts at 0.25. Goes from 0 to 1.5.
- **Swirl count**: Low: a few large swirls. High: many small ones. Starts at 2. Goes from 0.3 to 12.
- **Folds**: How many times the push is pushed again. 1 = wobble, 3 = marble. Starts at 2. Goes from 1 to 4, whole numbers only.
- **Strength**: Multiplies the look. Starts at 1. Goes from 0 to 3.
- **Flow**: How far the liquid churns during one loop. 0 = frozen. Starts at 1. Goes from 0 to 6.
- **Color swirl**: Shifts the colours along the flow, like oil on water. Starts at 0. Goes from 0 to 1.
- **Seed**: Starts at 1. Goes from 0 to 999, whole numbers only.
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

- [Displace](displace-map.md)
- [Style Melt](style-melt.md)
- [Turbulent Displace](displace.md)
