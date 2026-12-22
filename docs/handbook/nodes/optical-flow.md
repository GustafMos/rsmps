# Optical Flow

_Detect & Track_

Measures how every part of the picture moved since the previous frame (pyramidal Lucas-Kanade on the GPU).

## How to use

1. Wire a picture into Image.
2. Change Flow resolution, Pyramid levels and Level iterations in the panel until it looks right. Pyramid levels: Each level doubles the largest motion that can be followed (about 2 texels x 2^levels at flow resolution).
3. Its outputs are Flow (rg = motion) and Color wheel: wire the ones you need into the nodes that use them.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Measures how every part of the picture moved since the previous frame (pyramidal Lucas-Kanade on the GPU). Outputs a flow image for other nodes (red/green = motion as a fraction of the picture size per frame, right and down positive) and a color picture of it: hue = direction, brightness = speed. Needs moving footage; a still picture has no motion.

## Settings

- **Flow resolution**: Flow is measured at this fraction of the picture size (0.5 = half). Cost scales with the pixel count. The playback proxy already shrinks the picture, so flow gets cheaper while playing. Starts at 0.5. Goes from 0.1 to 1.
- **Pyramid levels**: Each level doubles the largest motion that can be followed (about 2 texels x 2^levels at flow resolution). Starts at 3. Goes from 1 to 6, whole numbers only.
- **Level iterations**: Solver passes per level. Cost = levels x iterations small passes. Starts at 2. Goes from 1 to 6, whole numbers only.
- **Window radius**: Larger = smoother, more stable flow in flat areas, softer edges. Starts at 3. Goes from 1 to 6, whole numbers only.
- **Full-scale speed**: Motion of this many pixels per frame shows at full brightness in the color wheel. Starts at 4 pixels. Goes from 0.1 to 200.
- **Live delay** _(advanced)_: On a live source: By pictures counts drawn pictures, so the delay grows when the computer is slow. By the clock keeps the delay the same in seconds and gets choppier instead. Choices: By pictures; By the clock. Starts as By pictures.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Flow (rg = motion)](../wires/image.md): A picture (one frame of a picture or video).
- [Color wheel](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Detect Motion](detect-motion.md)
- [Region Trails](region-trails.md)
