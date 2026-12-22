# Channels

_Color_

Shows, swaps or repacks the red, green, blue, alpha and brightness channels of an image.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Operation, Channel and Order in the panel until it looks right.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Operation**: Choices: Show channel; Swap color channels; Brightness to alpha; Alpha to gray image; Custom. Starts as Show channel.
- **Channel**: Choices: Red; Green; Blue; Alpha; Brightness. Starts as Brightness.
- **Order**: Choices: RGB; RBG; GRB; GBR; BRG; BGR. Starts as BGR.
- **Invert alpha**: A switch, off to start with.
- **Red from**: Choices: Red; Green; Blue; Alpha; Brightness; Black; White. Starts as Red.
- **Green from**: Choices: Red; Green; Blue; Alpha; Brightness; Black; White. Starts as Green.
- **Blue from**: Choices: Red; Green; Blue; Alpha; Brightness; Black; White. Starts as Blue.
- **Alpha from**: Choices: Red; Green; Blue; Alpha; Brightness; Black; White. Starts as Alpha.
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

- [Recolor](recolor.md)
