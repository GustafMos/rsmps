# Mesh Warp

_Transform_

Bends a picture by moving the points of a grid laid over it. The picture follows the grid smoothly.

## How to use

1. Wire a picture into Image and select this node. A grid of points appears on the picture.
2. Drag any point to bend the picture. Arrow keys nudge the selected point.
3. Use Columns and Rows for more or fewer points; the bend you made is kept.
4. Switch on Show Guides to draw the grid into the picture while you line it up on a real surface.

## Needs to be wired

- **Image** _(needed)_: Wire the picture to bend here.

## In more detail

Lay a grid of points over the picture and drag them to bend it: a curved screen, a dome, a column, a wavy flag.

## Settings

- **Columns**: Points across the picture. Starts at 4. Goes from 2 to 12, whole numbers only.
- **Rows**: Points down the picture. Starts at 4. Goes from 2 to 12, whole numbers only.
- **Mesh**: Rows of [x, y] points from 0 to 1 of the frame. Empty means a regular grid. Drag the points on the picture instead of typing.
- **Curve**: Smooth rounds the surface through the points. Linear joins them with straight patches. Choices: Smooth; Linear. Starts as Smooth.
- **Show Guides**: Draws the mesh lines into the picture, so you see them on the wall while lining up. A switch, off to start with.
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

- [Corner Pin](corner-pin.md)
- [Transform](transform.md)
