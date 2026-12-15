# Edge Blend

_Transform_

Fades the chosen edges of the picture to black along a curve that is corrected for the projector, so two projectors that overlap give one smooth picture.

## How to use

1. Overlap the two projectors by about the same amount you set here (15% of the width is a good start).
2. On the left projector's picture, give the node a Right fade. On the right projector's picture, give another one a Left fade of the same size.
3. Switch on Show Guides: the line at the inner end of each zone should sit where the other projector's picture begins. Line the two up on the wall.
4. If the overlap looks darker than the rest, raise Gamma; if it looks brighter, lower it. Switch the guides off when you are done.

## Needs to be wired

- **Image** _(needed)_: Wire the picture for one projector here.

## In more detail

Fades the edges of a picture so that where two projectors overlap, the overlap is not twice as bright.

## Settings

- **Right**: How far the right edge fades, as a percent of the picture width. Starts at 15 percent. Goes from 0 to 50.
- **Left**: How far the left edge fades, as a percent of the picture width. Starts at 0 percent. Goes from 0 to 50.
- **Top**: How far the top edge fades, as a percent of the picture height. Starts at 0 percent. Goes from 0 to 50.
- **Bottom**: How far the bottom edge fades, as a percent of the picture height. Starts at 0 percent. Goes from 0 to 50.
- **Curve**: Shape of the fade. Higher is steeper in the middle and softer at both ends. Starts at 2. Goes from 0.5 to 4.
- **Gamma**: Match the projector. Raise it if the overlap looks dark, lower it if it looks bright. Starts at 2.2. Goes from 1 to 3.
- **Black Level** _(advanced)_: Lifts black OUTSIDE the overlap so it matches the overlap, where two projectors' black adds up. Raise it until the blend zone no longer shows a darker or lighter band in a black picture. Starts at 0. Goes from 0 to 0.2.
- **Show Guides**: Draws a line at the inner end of every blend zone and a fainter line at its middle into the picture, to line the projectors up. A switch, off to start with.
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

- [Corner Pin](corner-pin.md)
- [Test Pattern](test-pattern.md)
