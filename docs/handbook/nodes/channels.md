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

- **Operation**: Choices: Show one channel as gray; Swap color channels; Brightness to alpha; Alpha to gray image; Custom. Starts as Show one channel as gray.
- **Channel**: Choices: Red; Green; Blue; Alpha; Brightness. Starts as Brightness.
- **Order**: Choices: RGB; RBG; GRB; GBR; BRG; BGR. Starts as BGR.
- **Invert alpha**: A switch, off to start with.
- **Red from**: Choices: Red; Green; Blue; Alpha; Brightness; Black; White. Starts as Red.
- **Green from**: Choices: Red; Green; Blue; Alpha; Brightness; Black; White. Starts as Green.
- **Blue from**: Choices: Red; Green; Blue; Alpha; Brightness; Black; White. Starts as Blue.
- **Alpha from**: Choices: Red; Green; Blue; Alpha; Brightness; Black; White. Starts as Alpha.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Recolor](recolor.md)
