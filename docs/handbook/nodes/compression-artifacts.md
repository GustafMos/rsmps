# Compression Artifacts

_Filter_

Heavy JPEG-style damage: visible 8x8 blocks, ringing around edges and smeared color.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Quality, Generations and Shift grid in the panel until it looks right. Quality: JPEG quality: 100 = almost lossless, 10 = very blocky, 1 = destroyed.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Heavy JPEG-style damage: visible 8x8 blocks, ringing around edges and smeared color. Runs a real DCT / quantise / inverse DCT round trip with the standard JPEG tables, optionally with 4:2:0 chroma subsampling, and can repeat it to mimic a picture saved over and over.

## Settings

- **Quality**: JPEG quality: 100 = almost lossless, 10 = very blocky, 1 = destroyed. Starts at 12. Goes from 1 to 100, whole numbers only.
- **Generations**: How many times the picture is saved again. Each one costs three passes over the picture. Starts at 1. Goes from 1 to 12, whole numbers only.
- **Shift grid**: Like a picture cropped or resized between saves: the blocks of each generation fall in different places, so the damage piles up instead of settling. A switch, on to start with.
- **Chroma smear**: Color is stored at half resolution (16 x 16 pixel blocks), which smears and bleeds color like a real JPEG. A switch, on to start with.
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

- [Datamosh Span](datamosh.md)
- [Codec Datamosh](datamosh-real.md)
- [Despeckle](despeckle.md)
