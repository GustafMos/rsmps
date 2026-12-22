# Projector Camera

_Generate_

Finds where a real projector stands from your 3D model, so the picture lands on the real object. Wire its Camera into the 3D Scene.

## How to use

1. Quickest start: select your 3D Scene, open Do more and press Calibrate Projector. It adds this node and wires it in. Or wire the 3D model of the object into 3D Model yourself.
2. Pick: turn the model by dragging and tap a corner you can also see on the real object. Do this for 4 points or more. Each gets a number.
3. Aim: switch to Aim and drag each numbered cross until the projected cross sits on that real corner. With 6 points or more the lens shift is found too.
4. The scene snaps onto the object. The point that fits worst is circled; fix it or switch it off in the list. Switch Show Guides off when it fits.

## Needs to be wired

- **3D Model** _(needed)_: Wire a 3D model

## In more detail

Finds where a real projector stands, from the 3D model of what it lights. Pick at least four points on the model, aim each at the real spot it sits on, and the Camera output is the projector: wire it into a 3D Scene and the picture lands on the object.

## Settings

- **Points**: The matched points: a spot on the model and where it must land in the projector picture. Made by tapping in the viewer.
- **Selected point**: Text.
- **View**: Pick: turn the model and tap points on it. Aim: see the projector's picture and drag the crosses. Choices: Pick; Aim. Starts as Pick.
- **Show Guides**: Draw the model edges and the numbered crosses. Off: fully transparent. A switch, on to start with.
- **Snap to Vertices**: A tap on the model jumps to the nearest corner. A switch, on to start with.
- **Lens Shift X** _(advanced)_: Used with fewer than six points or flat points. With six or more it is found for you. Starts at 0. Goes from -1 to 1.
- **Lens Shift Y** _(advanced)_: Used with fewer than six points or flat points. With six or more it is found for you. Starts at 0. Goes from -1 to 1.
- **Starting FOV** _(advanced)_: A first guess of the lens angle. The solver starts here. Starts at 30 degrees. Goes from 5 to 120.

## Wires in

- [3D Model](../wires/model.md) _(needed)_: A real 3D model made of meshes.

## Wires out

- [Camera](../wires/camera.md): A 3D camera: the point of view, field of view and what it carries with it.
- [Guides](../wires/image.md): A picture (one frame of a picture or video).
- [Picks](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [3D Scene](scene-3d.md)
- [3D Camera](camera.md)
- [Projection Map](projection-map.md)
- [Corner Pin](corner-pin.md)

## See it working

These templates use it. Open one and press play.

- **Projector Camera: map a box** (template): Light a real box from its 3D model. Select the Projector Camera, tap 6 corners in Pick, switch to Aim and drag each cross onto the real corner.
