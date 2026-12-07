# Gradient Map

_Color_

Recolors the image by mapping its brightness through a palette: darkest pixels take the first color, brightest the last.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Gradient, Hard steps and Reverse in the panel until it looks right. Gradient: Dark to light.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Gradient**: Dark to light. A list of colors (4 to start with).
- **Hard steps**: A switch, off to start with.
- **Reverse**: A switch, off to start with.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Recolor](recolor.md)

## See it working

These templates use it. Open one and press play.

- **Glow Blobs** (template): Your clip melted into soft bright cyan shapes on near-black, with a strong blue glow, fine scan lines and a thin frame. Change Blob size to taste.
