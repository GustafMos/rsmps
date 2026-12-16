# Shift

_Transform_

Move the picture sideways or up and down by a number of pixels. With a picture in Map, every part of it moves by its own amount.

## How to use

1. Wire a picture into Image. It moves 40 px to the right straight away.
2. To split the colors: open "Only affect" and untick Green and Blue, so only red moves. Add a second Shift for blue, the other way.
3. To tear rows: wire a Bands picture into Map. Gray stays, lighter rows go right, darker rows go left.
4. Change Move right and Move down (negative = the other way), and Edge shows for what fills the gap.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Move the picture sideways or up and down by a number of pixels. Wire a gray picture into Map and every row, block or pixel moves by its own amount (mid gray stays, white goes one way, black the other): wire Bands for tearing rows. Use "Only affect" to move just one color, for a color split.

## Settings

- **Move right**: Pixels to the right. Negative = left. With a Map: the most any part moves. Starts at 40 pixels. Goes from -4000 to 4000.
- **Move down**: Pixels down. Negative = up. Starts at 0 pixels. Goes from -4000 to 4000.
- **Edge shows**: The gap the move leaves: the other side of the picture, the stretched edge, or nothing. Choices: The other side; Stretch the edge; Nothing. Starts as The other side.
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
- [Map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Scroll](scroll.md)
- [Displace](displace-map.md)
- [Bands](bands.md)

## See it working

These templates use it. Open one and press play.

- **Build your own glitch** (template): A glitch made from small parts: split the colors, tear rows, pixelate patches, and let random bursts switch it on and off. Follow the numbers 1 to 5.
