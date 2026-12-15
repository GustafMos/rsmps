# Depth Scan

_Filter_

Scanner effects that move through the depth of a picture: a sheet of light sweeping from near to far, flowing contour lines, a grid or point cloud wrapped round the shapes.

## How to use

1. Wire a picture into Image and a picture into Depth, or send a picture that carries a Depth layer (Attach Layer) and leave Depth empty.
2. You can also wire a mask into Mask (optional).
3. Change Style, Picture and Sweeps per loop in the panel until it looks right.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.
- **Depth** _(needed)_: Wire a depth map here, or send a picture that carries a Depth layer.

## In more detail

Scanner effects that move through the depth of a picture: a sheet of light sweeping from near to far, flowing contour lines, a grid or point cloud wrapped round the shapes. Wire a depth map (AI Depth or Depth Estimate) into Depth.

## Settings

- **Style**: Choices: Scan wave; Contours; Grid; Dots; Scanlines. Starts as Scan wave.
- **Picture**: Reveals the picture: black until the wave has passed, then the picture stays lit behind it for the length of the afterglow. Choices: Over the picture; Over a dimmed picture; Reveals the picture; Effect only. Starts as Over the picture.
- **Sweeps per loop**: How many times the wave travels through the scene per loop. Above 0 goes from near to far, below 0 from far to near, 0 stands still at Position. Starts at 1. Goes from -8 to 8, whole numbers only.
- **Position**: Where the wave stands (0 = nearest, 1 = farthest). Wire a number here, for example a sound level, to drive it yourself. Starts at 0.5. Goes from 0 to 1.
- **Waves**: How many waves (or contour lines) are in the scene at once. Starts at 1. Goes from 1 to 60, whole numbers only.
- **Line thickness**: Starts at 3 pixels. Goes from 0.5 to 60.
- **Afterglow** _(advanced)_: How long the scene stays lit behind the wave, as a share of the distance between two waves. Starts at 0.35. Goes from 0 to 1.
- **Density** _(advanced)_: Grid lines, dots or scanlines across the picture height. Starts at 40. Goes from 4 to 300, whole numbers only.
- **Depth push** _(advanced)_: How far near parts push the grid, dots or lines aside, so the pattern wraps round the shapes. Starts at 0.06. Goes from -0.5 to 0.5.
- **Color**: A color, starting at #4dffd9.
- **Color by depth** _(advanced)_: Shifts the colour with the distance: near and far get different hues. Starts at 0. Goes from 0 to 1.
- **Glow**: Starts at 0.6. Goes from 0 to 3.
- **Brightness**: Starts at 1.2. Goes from 0 to 4.
- **Smooth the depth** _(advanced)_: Depth maps are rough at the edges; a little smoothing gives cleaner lines. Starts at 2 pixels. Goes from 0 to 40.
- **Dark is near**: Depth maps here are bright where the scene is near. Turn on for one made the other way round. A switch, off to start with.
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
- [Depth](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Line Displacement](line-modulation.md)
- [Slit Scan](slit-scan.md)
- [Despeckle](despeckle.md)
