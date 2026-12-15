# Corner Pin

_Transform_

Moves the four corners of a picture anywhere you like, with true perspective, so it lines up with a wall, a screen or a projector surface.

## How to use

1. Wire a picture into Image and select this node. Four numbered handles appear on the picture.
2. Drag each handle onto the corner of the surface you want to cover. Arrow keys nudge the selected handle.
3. Switch on Show Guides to draw a grid and corner marks into the picture, so you can line it up on the real wall.
4. Choose Unpin to do the opposite: pull a skewed surface in a photo flat.

## Needs to be wired

- **Image** _(needed)_: Wire the picture to pin here.

## In more detail

Drag the four corners of the picture to fit it onto a skewed surface: a wall, a screen, a box side. Perspective is kept straight.

## Settings

- **Corners**: Four [x, y] points from 0 to 1 of the frame: top-left, top-right, bottom-right, bottom-left. They may go outside the frame (-0.5 to 1.5). Drag the handles on the picture instead of typing.
- **Interpolation**: Perspective keeps straight lines straight in depth (a wall seen at an angle). Bilinear keeps rows and columns evenly spaced. Choices: Perspective; Bilinear. Starts as Perspective.
- **Direction** _(advanced)_: Pin puts the picture into the four corners. Unpin takes what is inside the four corners and stretches it to fill the frame (straightens a photographed screen). Choices: Pin; Unpin. Starts as Pin.
- **Soften** _(advanced)_: Soft edge of the pinned picture. 1 is a clean, smooth edge; 0 is a hard stair-stepped edge. Starts at 1 pixels. Goes from 0 to 200.
- **Show Guides**: Draws a grid, the outline and numbered-looking corner marks into the picture, so you see them on the wall while lining up. A switch, off to start with.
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

- [Mesh Warp](mesh-warp.md)
- [Transform](transform.md)
