# Facing Mask

_Mask_

Picks the parts of a picture that face a direction (the undersides, the tops, one side), using a normal map.

## How to use

1. Wire a normal map into Normal map. Make one with a Normal Map node: for a photo, feed it a Depth from Picture result and set Height from to Depth map.
2. Pick which way the parts should face: Down, Up, Left, Right or Toward you.
3. Make Width bigger to take in more of the surface, and Softness bigger for a gentler edge.
4. Wire the Mask output into the Mask socket of an effect to limit it to those parts.

## Needs to be wired

- **Normal map** _(needed)_: Wire a normal map here (Normal Map node).

## In more detail

Picks the parts of a picture that face a direction, using a normal map: the undersides of things, their tops, or their left or right sides. Use the mask to put any effect only on those parts. Flat areas are left out unless you pick Toward you.

## Settings

- **Facing**: Which way the picked parts point. Down = undersides, Up = tops. Choices: Down; Up; Left; Right; Toward you; Custom. Starts as Down.
- **Direction**: Compass angle: 0 = up, 90 = right, 180 = down, 270 = left. Starts at 180 degrees. Goes from 0 to 360.
- **Toward you**: 0 = along the picture, 90 = straight at you. Starts at 0 degrees. Goes from 0 to 90.
- **Width**: How wide the range of directions is. Bigger takes in more of the surface. Starts at 80 degrees. Goes from 1 to 180.
- **Softness**: How gently the edge of the range fades out. Starts at 25 degrees. Goes from 0 to 90.
- **Green channel**: Use the same as the Normal Map node that made the picture. OpenGL: green points up. DirectX: green points down. Choices: OpenGL, Y up; DirectX, Y down. Starts as OpenGL, Y up.

## Wires in

- [Normal map](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Normal Map](normal-map.md)
- [Depth from Picture](depth-estimate.md)
- [Feather Mask](mask-feather.md)

## See it working

These templates use it. Open one and press play.

- **Glow on the undersides** (template): Your picture with a glow only on the parts that face down, like the bottoms of objects. Pick Up, Left or Right on the Facing Mask.
