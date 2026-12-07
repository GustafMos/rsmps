# Resize

_Transform_

Change the image resolution by percent, to a given height / width / long side, or to an exact size.

## How to use

1. Wire a picture into Image.
2. Change Resize by, Scale and Width in the panel until it looks right.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Resize by**: Choices: Scale by percent; Fit height; Fit width; Fit long side; Exact size. Starts as Scale by percent.
- **Scale**: Starts at 50 percent. Goes from 1 to 1000.
- **Width**: Starts at 512. Goes from 1 to 16000, whole numbers only.
- **Height**: Starts at 512. Goes from 1 to 16000, whole numbers only.
- **Long side**: Starts at 512. Goes from 1 to 16000, whole numbers only.
- **Filter**: Clean averages every covered pixel when shrinking, so there is no aliasing. When enlarging it behaves like Smooth. Choices: Clean; Smooth; Sharp. Starts as Clean.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Render Scale](render-scale.md)
- [Transform](transform.md)
