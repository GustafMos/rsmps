# Freeze into Points

_Points_

Catches a thing at the moments you choose and keeps it as points standing in the room, drawn as cubes, while the video and the camera move on.

## How to use

1. Wire your video into Picture and a mask of the thing into What to freeze.
2. Move to the moment you want and press Freeze now; press again for more. On a live camera it keeps what the camera sees right now.
3. Wire the camera of the shot (Camera Tracker or World AR Camera) into Shot camera so the cubes stay put in the room.
4. Wire a Depth picture for real 3D shape. To look from another side, use Orbit view or wire a 3D Camera into View from.

## Needs to be wired

- **Picture** _(needed)_: Wire a video or camera here.

## Settings

- **Moments**: Set it in the panel and watch what changes.
- **Catch now**: Set by the Freeze now button while a live camera plays: the time of the press. The node then catches the frame it is drawing. Starts at 0.
- **Live catches**: The live catches kept in the project (hidden stored media).
- **Stand at**: Choices: Middle; Old place. Starts as Middle.
- **Points per freeze**: How many points one freeze is made of. More points look finer and take longer to catch. Starts at 20000. Goes from 500 to 60000, whole numbers only.
- **Cube size**: 1 = cubes just touch. Smaller leaves gaps, bigger makes them overlap. Starts at 1. Goes from 0.1 to 4.
- **Show each freeze** _(advanced)_: Each freeze can appear when its moment comes (the statues stand up one by one) or be there all the time (a loop then has no pop). Choices: From its moment on; All the time. Starts as From its moment on.
- **Keep newest** _(advanced)_: Only show this many of the latest freezes; older ones disappear. 0 = all of them. Starts at 0. Goes from 0 to 24, whole numbers only.
- **Place by** _(advanced)_: How far away the thing is. Automatic uses the best thing it knows: a real depth from 3D nodes, spots the camera saw, the floor, or the Distance below. Choices: Automatic; Camera's known spots; The floor; Distance below. Starts as Automatic.
- **Distance** _(advanced)_: How far away the thing sits when nothing else says so. Starts at 4.5. Goes from 0.1 to 100.
- **Depth amount** _(advanced)_: How deep the shape is when the Depth picture has no real size. 1 = as deep as the thing is wide. Starts at 1. Goes from 0 to 4.
- **Depth picture is** _(advanced)_: How the wired Depth picture is read. Automatic takes a picture with real distances (from 3D nodes) as it is and anything else as white = near. Choices: Automatic; White = near; Black = near; From 3D nodes. Starts as Automatic.
- **Trim stray points** _(advanced)_: Drops points far in front of or behind the thing, which a sloppy mask edge catches. 0 = keep everything. Starts at 0.5. Goes from 0 to 1.
- **Behind the cubes** _(advanced)_: The picture shows the cubes over your video. Nothing is see-through: only the cubes are left, to layer by hand. Choices: The picture; Nothing. Starts as The picture.

## Wires in

- [Picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [What to freeze](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Shot camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [View from](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Depth](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Picture](../wires/image.md): A picture (one frame of a picture or video).
- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Connect next

- [Draw Points](draw-points.md)
- [To Points](to-points.md)
- [Person Mask](person-mask.md)

## See it working

These templates use it. Open one and press play.

- **Frozen in space** (template): A cube glides across a 3D room filmed by a slowly moving camera and leaves cube statues standing in the room behind it. Press play, then swap the cube for your own video.
