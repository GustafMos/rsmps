# Paper / Texture Overlay

_Stylize_

Lays a scanned texture (paper, tape, scribbles, pencil shading) over the picture: multiply, screen or overlay, with scale and an optional hand-made "boil" that shifts the texture a.

## How to use

1. Wire a picture into Image.
2. You can also wire a picture into Texture and a mask into Mask (optional).
3. Choose your file in Library texture. Change Blend, Amount and Scale in the panel until it looks right. Scale: 1 = the texture covers the frame once. Above 1 it repeats (smaller); below 1 it is enlarged.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Lays a scanned texture (paper, tape, scribbles, pencil shading) over the picture: multiply, screen or overlay, with scale and an optional hand-made "boil" that shifts the texture a little on every frame and repeats in whole cycles so the loop stays seamless. Pick a texture from your scanned-texture shelf or wire an image.

## Settings

- **Library texture**: Choose a scanned texture (Scan tab, "Scan a texture" saves to your Textures shelf). A wired Texture input wins. Your own files: drop them on the node or choose them here.
- **Blend**: Choices: Multiply; Screen; Overlay. Starts as Multiply.
- **Amount**: Starts at 0.8. Goes from 0 to 1.
- **Scale**: 1 = the texture covers the frame once. Above 1 it repeats (smaller); below 1 it is enlarged. Starts at 1. Goes from 0.1 to 8.
- **Offset**: Two numbers, starting at 0 and 0. Each goes from -1 to 1.
- **Boil**: How far (as a fraction of the texture) it shifts between poses. 0 = still. Starts at 0. Goes from 0 to 0.2.
- **Poses**: Different positions before it repeats. The count is reduced to a divisor of the project length, so the loop is whole cycles. Starts at 3. Goes from 2 to 12, whole numbers only.
- **Change every N**: Starts at 1. Goes from 1 to 12, whole numbers only.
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
- [Texture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Film Gauge](film-gauge.md)
- [Film Grain](grain.md)
- [Analog Video](analog-video.md)
