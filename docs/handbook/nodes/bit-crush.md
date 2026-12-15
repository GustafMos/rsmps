# Bit Crush

_Color_

Throws color precision away: a different bit depth per channel with optional dither noise, plus broken-hardware tricks like swapping channels and XOR-ing bits of each channel (emulated.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Red bits, Green bits and Blue bits in the panel until it looks right.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Throws color precision away: a different bit depth per channel with optional dither noise, plus broken-hardware tricks like swapping channels and XOR-ing bits of each channel (emulated exactly on 8-bit values).

## Settings

- **Red bits**: Starts at 3. Goes from 1 to 8, whole numbers only.
- **Green bits**: Starts at 3. Goes from 1 to 8, whole numbers only.
- **Blue bits**: Starts at 2. Goes from 1 to 8, whole numbers only.
- **Dither noise**: 0 = hard bands, 1 = noise spread over one full step, which hides the banding. Starts at 0.5. Goes from 0 to 1.
- **Noise type**: Choices: Ordered Bayer 4x4; Random. Starts as Ordered Bayer 4x4.
- **Swap channels**: Choices: Keep order; R B G; G R B; G B R; B R G; B G R. Starts as Keep order.
- **XOR red with**: Flips these bits of the 8-bit red value (0 = off). 128 inverts the top half. Starts at 0. Goes from 0 to 255, whole numbers only.
- **XOR green with**: Starts at 0. Goes from 0 to 255, whole numbers only.
- **XOR blue with**: Starts at 0. Goes from 0 to 255, whole numbers only.
- **Rotate bits by**: Rolls the 8 bits of every channel to the left. Starts at 0. Goes from 0 to 7, whole numbers only.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.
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

- [Posterize](posterize.md)
- [Color Correct](color-adjust.md)
- [Color Space](color-space.md)
