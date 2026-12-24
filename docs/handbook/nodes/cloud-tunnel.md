# Cloud Tunnel

_Generate_

Draws a sky of cloud you fall through, with smoke in front of your picture.

## How to use

1. Add it. It shows a drifting sky with smoke by itself.
2. Wire Depth Flight Image into Behind and its Depth into Depth.
3. Wire Page Input Position into Fall, so scrolling makes the clouds stream.
4. Wire a picture into Take colors from to give the air its colours.

## In more detail

A sky you fall through: cloud streaming past a soft moon, your picture over it, and lit smoke drifting in front. Smoke stays behind what a depth map says is near and can be pushed. Falling moves with the Fall number.

## Settings

- **Fall**: How far has been fallen, in sections. Starts at 0. At least -100000.
- **Light color**: Not used while colours come from a picture. A color, starting at #ddd6dd.
- **Shade color**: A color, starting at #8c85a4.
- **Amount**: How much smoke is in front. Starts at 0.6. Goes from 0 to 1.5.
- **Light position**: Where the soft moon stands (from the left, from the top). Two numbers, starting at 0.74 and 0.16. Each goes from 0 to 1.
- **Tall: light place** _(advanced)_: On a tall picture, such as a phone. Left as it is, Light position counts there too. Two numbers, starting at 0.74 and 0.16. Each goes from 0 to 1.
- **Light wander** _(advanced)_: 0 = it barely moves, 1 = it wanders slowly across the sky. Starts at 0. Goes from 0 to 1.
- **Light softness** _(advanced)_: 0 = a clear disc, 1 = only a glow. Starts at 0. Goes from 0 to 1.
- **Light**: Starts at 1. Goes from 0 to 1.5.
- **Deep colors**: 0 = pale air, 1 = the deep colours of the picture. Starts at 0. Goes from 0 to 1.
- **Blend to next** _(advanced)_: Starts at 0. Goes from 0 to 1.
- **Sky drift** _(advanced)_: How fast the far cloud drifts, in pictures of cloud per second, apart from the smoke. 0 = with the smoke. Starts at 0. Goes from 0 to 0.1.
- **Drift** _(advanced)_: How often the cloud passes by itself in one loop. Starts at 1 cycles per loop, or per second (the unit button). Goes from 0 to 8, whole numbers only.
- **Repeats after** _(advanced)_: Sections after which the sky is the same again. Set it to Page Input Sections and the preview loops without a jump. Starts at 3. Goes from 1 to 1000, whole numbers only.

## Wires in

- [Behind](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Depth](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Push map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Take colors from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Next colors](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Light position](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.

## Connect next

- [Depth Flight](depth-flight.md)
- [Page Input](page-input.md)
- [Pointer Trail](pointer-trail.md)
- [Light Shafts](light-shafts.md)

## See it working

These templates use it. Open one and press play.

- **Fall through pictures** (template): Scroll down and fall through your pictures: cloud gathers, each turns sharp, and you fly through it into the next.
- **Live portfolio page** (template): A whole portfolio website you fall through: your name, your projects over the moving pictures, a page for each, a drifting index and an About page. Press Export website.
