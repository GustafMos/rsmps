# Despill

_Mask_

Removes the color cast of a key color (green or blue screen spill) from the image edges.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Key color, Amount and Limit in the panel until it looks right. Key color: Wire a picture of the empty backdrop (a clean plate) to remove the cast pixel by pixel.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Key color**: Wire a picture of the empty backdrop (a clean plate) to remove the cast pixel by pixel. A color, starting at #00b340.
- **Amount**: Starts at 1. Goes from 0 to 1.
- **Limit**: Choices: Average; Maximum. Starts as Average.
- **Keep brightness**: Adds back the brightness lost by removing the cast. Starts at 0.5. Goes from 0 to 1.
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

- [Chroma Key](key-color.md)
