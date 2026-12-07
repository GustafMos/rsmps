# Draw Track

_Game_

Shows a Race Track's road from your game camera.

## How to use

1. Wire a Race Track's Track into this node.
2. Wire the same 3D Camera your car uses into this node.
3. Merge its Image between your floor and your car.

## In more detail

Draws a Race Track from a 3D Camera, on the floor, see-through where there is no road. Use it when the camera follows the car: the road cannot take that camera itself, because the car already waits for the road.

## Settings

This node has no settings. Wire it up and it does its job.

## Wires in

- [Track](../wires/track.md) _(optional)_: A closed race road (its center line and width).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Race Track](race-track.md)
- [3D Camera](camera.md)

## See it working

These templates use it. Open one and press play.

- **Trippy Kart** (template): A neon kart race: drive the twisty road, grab the rainbow gems and finish 3 laps.
