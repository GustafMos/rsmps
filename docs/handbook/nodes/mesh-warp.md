# Mesh Warp

_Transform_

Bends a picture by moving the points of a grid laid over it. The picture follows the grid smoothly.

## How to use

1. Wire a picture into Image and select this node. Drag any point of the grid to bend the picture; arrow keys nudge it.
2. Use Columns and Rows for more or fewer points. Show Guides draws the grid into the picture while you line it up on a real surface.
3. Switch on Proportional Edit (or press O) so a dragged point softly pulls the points near it. Falloff Radius sets how far it reaches. Pull past a neighbour and it is pushed along.
4. Press Key to animate the grid: it adds a Mesh Keyframes node wired into Mesh. Move the play-head and drag points to add more keys.

## Needs to be wired

- **Image** _(needed)_: Wire the picture to bend here.

## In more detail

Lay a grid of points over the picture and drag them to bend it: a curved screen, a dome, a column, a wavy flag.

## Settings

- **Columns**: Points across the picture. Starts at 4. Goes from 2 to 12, whole numbers only.
- **Rows**: Points down the picture. Starts at 4. Goes from 2 to 12, whole numbers only.
- **Mesh**: Rows of [x, y] points from 0 to 1 of the frame. Empty means a regular grid. Drag the points on the picture instead of typing. Points stop before the picture would fold over itself.
- **Curve**: Smooth rounds the surface through the points. Linear joins them with straight patches. Choices: Smooth; Linear. Starts as Smooth.
- **Proportional Edit**: Dragging a point softly pulls the points near it along, and a hard pull pushes them out of the way instead of stopping. An editing aid only: it does not change the picture by itself. A switch, off to start with.
- **Falloff**: How the pull fades with distance: Smooth (soft hill), Sphere (round, strong near the point), Root (long tail), Sharp (tight peak), Linear, Constant (all the same), Random (each point by its own random amount). Choices: Smooth; Sphere; Root; Sharp; Linear; Constant; Random. Starts as Smooth.
- **Falloff Radius**: How far the soft pull reaches, as a fraction of the picture width. The mouse wheel (or a two-finger pinch) changes it while you drag. Starts at 0.6. Goes from 0.05 to 1.5.
- **Show Guides**: Draws the mesh lines into the picture, so you see them on the wall while lining up. A switch, off to start with.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mesh](../wires/points.md) _(optional)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Corner Pin](corner-pin.md)
- [Transform](transform.md)
