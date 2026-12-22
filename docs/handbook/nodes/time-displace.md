# Time Displace

_Time_

Every pixel shows its own moment: a map picture (brightness) decides how far into the past or future each pixel looks. Dark areas show now, bright areas show the far end of the range.

## How to use

1. Wire a picture into Image and a picture into Map (brightness = time).
2. You can also wire a mask into Mask (optional).
3. Change Range, Looks into the and Time slices in the panel until it looks right. Range: Time offset of a white map pixel. Black = now.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.
- **Map (brightness = time)** _(needed)_: Wire a picture here.

## In more detail

Every pixel shows its own moment: a map picture (brightness) decides how far into the past or future each pixel looks. Dark areas show now, bright areas show the far end of the range. Use a gradient for a slit scan, noise or a mask for ghostly, melting time.

## Settings

- **Range**: Time offset of a white map pixel. Black = now. Starts at 1 seconds. Goes from 0 to 60.
- **Looks into the**: Choices: Past; Future. Starts as Past.
- **Time slices**: Distinct moments used. Cost per frame: one input pull per distinct frame (none for a still input) and one GPU pass per 8 slices. Starts at 16. Goes from 2 to 128, whole numbers only.
- **Smooth slices**: 0 = hard bands, 1 = blended. Starts at 1. Goes from 0 to 1.
- **Invert map**: A switch, off to start with.
- **Live delay** _(advanced)_: On a live source: By pictures counts drawn pictures, so the delay grows when the computer is slow. By the clock keeps the delay the same in seconds and gets choppier instead. Choices: By pictures; By the clock. Starts as By pictures.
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
- [Map (brightness = time)](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Echo](echo.md)
- [Feedback](feedback.md)
- [Frame Array](frame-array.md)
