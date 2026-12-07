# Invert

_Color_

Turns colors into their opposites, like a photographic negative.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Mode, Amount and Mix in the panel until it looks right.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Mode**: Choices: Negative; Lightness only. Starts as Negative.
- **Amount**: Starts at 1. Goes from 0 to 1.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Film Stock](film-stock.md)
