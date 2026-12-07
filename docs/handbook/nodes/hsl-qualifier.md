# HSL Qualifier

_Mask_

Selects pixels by explicit hue, saturation and lightness ranges with soft edges, like the HSL qualifier of a grading app.

## How to use

1. Wire a picture into Image.
2. Change Hue, Hue width and Hue softness in the panel until it does what you want. Hue: HSL hue of the encoded picture: 0 red, 60 yellow, 120 green, 180 cyan, 240 blue, 300 magenta.
3. Its outputs are Matte and Preview: wire the ones you need into the nodes that use them.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Selects pixels by explicit hue, saturation and lightness ranges with soft edges, like the HSL qualifier of a grading app. The matte comes out as a Mask: wire it into any node's Mask input to limit it to "the blue of the sea". Turn on the preview to see what is selected.

## Settings

- **Hue**: HSL hue of the encoded picture: 0 red, 60 yellow, 120 green, 180 cyan, 240 blue, 300 magenta. Starts at 220 degrees. Goes from 0 to 360.
- **Hue width**: Half-width of the fully selected hue band. 180 turns the hue test off. Grays (no hue) are never selected while the test is on. Starts at 30 degrees. Goes from 0 to 180.
- **Hue softness**: Starts at 15 degrees. Goes from 0 to 90.
- **Saturation low**: Starts at 0. Goes from 0 to 1.
- **Saturation high**: Starts at 1. Goes from 0 to 1.
- **Sat softness**: Starts at 0.1. Goes from 0 to 1.
- **Lightness low**: HSL lightness (max + min) / 2 of the stored values. Starts at 0. Goes from 0 to 1.
- **Lightness high**: Starts at 1. Goes from 0 to 1.
- **Lightness softness**: Starts at 0.1. Goes from 0 to 1.
- **Invert**: A switch, off to start with.
- **Preview**: The Preview output (one extra pass, only when on). The Matte output is always a plain mask you can also view directly. Choices: Off; Color on gray. Starts as Off.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Matte](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).
- [Preview](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Chroma Key](key-color.md)
- [Similar Color](color-range.md)
- [Key Luma](key-luma.md)
