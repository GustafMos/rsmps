# Pixel Upscale

_Pixel Art_

Enlarges by a whole number with nearest-neighbor sampling, so pixel art stays perfectly crisp.

## How to use

1. Wire a picture into Image.
2. Change Mode, Factor and Target size in the panel until it looks right. Target size: Uses the largest whole factor that does not exceed this many pixels.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Mode**: Choices: Factor; Fit to height; Fit to width. Starts as Factor.
- **Factor**: Starts at 4. Goes from 1 to 256, whole numbers only.
- **Target size**: Uses the largest whole factor that does not exceed this many pixels. Starts at 1080. Goes from 1 to 32768, whole numbers only.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Pixel Cleanup](clean-pixels.md)
- [Pixel Outline](pixel-outline.md)
