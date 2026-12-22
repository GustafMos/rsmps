# Datamosh

_Filter_

Datamosh over a chosen span: the look of a video that lost its key frames.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Mosh starts at, Mosh lasts and Key frame every in the panel until it looks right. Mosh starts at: Position in the loop where the key frame is dropped. Wraps around the loop end.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Datamosh over a chosen span: the look of a video that lost its key frames. During a chosen part of the loop the picture stops updating and is only smeared by the motion of the new frames, so shapes melt and drag. Needs moving footage; a still picture comes back unchanged. Inherently temporal: set the span to 0 length to switch it off. Use this to mosh one moment; for a repeating mosh with automatic key frames use Motion Smear.

## Settings

- **Mosh starts at**: Position in the loop where the key frame is dropped. Wraps around the loop end. Starts at 0.3 of the picture size (0 to 1). Goes from 0 to 1.
- **Mosh lasts**: Share of the loop. 0 = off. Starts at 0.4 of the picture size (0 to 1). Goes from 0 to 1.
- **Key frame every**: 0 = never inside the span. Otherwise the picture snaps back to the real frame this often, then melts again. Starts at 0. Goes from 0 to 240, whole numbers only.
- **Max melt frames**: The most frames of motion that pile up before the picture is rebuilt. Each one re-renders the input once, so this is the cost limit. Starts at 12. Goes from 1 to 96, whole numbers only.
- **Block size**: Size of the motion blocks. Larger = chunkier smear. Wire Pixelate's Pixel size in, or pick it under Same pixel size as..., and each block is one art pixel (minimum 4 px); type a whole multiple of it for bigger blocks that stay on the pixel grid. Starts at 16 pixels. Goes from 4 to 128.
- **Max motion**: The largest motion that is followed. Starts at 16 pixels. Goes from 2 to 128.
- **Smear amount**: 0 = the held frame stays frozen, 1 = follows the motion exactly, 2 = exaggerated. Starts at 1. Goes from 0 to 2.
- **Live delay** _(advanced)_: On a live source: By pictures counts drawn pictures, so the delay grows when the computer is slow. By the clock keeps the delay the same in seconds and gets choppier instead. Choices: By pictures; By the clock. Starts as By pictures.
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

- [Codec Datamosh](datamosh-real.md)
- [Pixel Sort](pixel-sort.md)
- [Digital Glitch](glitch.md)
