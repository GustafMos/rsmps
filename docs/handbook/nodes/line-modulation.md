# Line Displacement

_Filter_

Redraws the picture as a stack of lines, each pushed sideways off its straight path by the brightness (or an optional height image) beneath it: glowing scan-line portraits, ridge-line.

## How to use

1. Wire a picture into Image.
2. You can also wire a picture into Height and a mask into Mask (optional).
3. Change Line count, Line angle and Line thickness in the panel until it looks right. Line angle: 0 = horizontal lines, 90 = vertical.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Redraws the picture as a stack of lines, each pushed sideways off its straight path by the brightness (or an optional height image) beneath it: glowing scan-line portraits, ridge-line "terrain" plots, oscilloscope looks.

## Settings

- **Line count**: Starts at 64. Goes from 2 to 1000, whole numbers only.
- **Line angle**: 0 = horizontal lines, 90 = vertical. Starts at 0 degrees. Goes from -180 to 180.
- **Line thickness**: Starts at 1.6 pixels. Goes from 0.2 to 40.
- **Displacement**: How far a fully bright spot pushes a line. Starts at 24 pixels. Goes from 0 to 400.
- **Smooth the height** _(advanced)_: Starts at 2 pixels. Goes from 0 to 100.
- **Height contrast** _(advanced)_: Starts at 1.6. Goes from 0 to 4.
- **Dark pushes up**: A switch, off to start with.
- **Light lines**: Lines glow where the picture is bright and fade where it is dark, so the subject emerges from the lines. Starts at 0.7. Goes from 0 to 1.
- **Occlusion** _(advanced)_: Classic ridge-line plot: a raised line blocks the lines above it. A switch, off to start with.
- **Bright = thicker** _(advanced)_: Line thickness follows the picture: fat lines in bright areas, hairlines in dark ones, so shading appears as line density. Starts at 0. Goes from 0 to 1.
- **Line color from**: Choices: The color below; The picture. Starts as The color below.
- **Line color**: A color, starting at #59ffe6.
- **Background**: Set alpha to 0 for a transparent background. A color, starting at #000000.
- **Glow**: Starts at 0.5. Goes from 0 to 3.
- **Glow size** _(advanced)_: Starts at 4 pixels. Goes from 0.5 to 60.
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
- [Height](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Depth Scan](depth-scan.md)
- [Edge Detect](edge-detect.md)
- [Normal Map](normal-map.md)

## See it working

These templates use it. Open one and press play.

- **Scan line relief** (template): Turns scanned lines into lit, raised relief.
