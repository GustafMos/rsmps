# Posterize

_Color_

Reduces each color channel to a few flat steps for a poster or comic look.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Steps per channel, Strength and Mix in the panel until it looks right.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Steps per channel**: Starts at 4. Goes from 2 to 32, whole numbers only.
- **Strength**: Starts at 1. Goes from 0 to 1.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Color Crush](bit-crush.md)
- [Levels](levels.md)
- [Scope](scope.md)
