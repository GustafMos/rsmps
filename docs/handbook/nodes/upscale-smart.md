# Smart Upscale

_Filter_

Enlarges a picture with a method that suits it: crisp pixels, smooth photo-style interpolation (Lanczos or bicubic), an edge-sharpened mode for drawings and line art, or the.

## How to use

1. Wire a picture into Image.
2. Change Method, Size by and Factor in the panel until it looks right. Factor: Scale2x/Scale3x chain whole 2x and 3x steps (4x = 2x twice) and finish with nearest to the exact size.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Enlarges a picture with a method that suits it: crisp pixels, smooth photo-style interpolation (Lanczos or bicubic), an edge-sharpened mode for drawings and line art, or the Scale2x/Scale3x pixel-art rules. Choose a factor or an exact output height.

## Settings

- **Method**: Choices: Nearest; Bicubic; Lanczos; Edge-sharpened; Scale2x / Scale3x. Starts as Lanczos.
- **Size by**: Choices: Factor; Output height. Starts as Factor.
- **Factor**: Scale2x/Scale3x chain whole 2x and 3x steps (4x = 2x twice) and finish with nearest to the exact size. Starts at 2. Goes from 1 to 16.
- **Output height**: Literal pixels of the output, like Resize. The width follows the aspect ratio. Starts at 1080. Goes from 1 to 16384, whole numbers only.
- **Edge crispness**: Starts at 0.8. Goes from 0 to 1.
- **Edge reach**: In source pixels. Starts at 1.2. Goes from 0.5 to 6.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## See it working

These templates use it. Open one and press play.

- **Scanned drawing cleanup** (template): Photos or scans of pencil drawings: remove the paper, keep the line.
