# Pointer Trail

_Web_

Draws where the pointer has been as a push map for smoke and particles.

## How to use

1. Add it. A gentle made-up stroke moves by itself in the editor.
2. Wire Push map into the Push map of Cloud Tunnel or Depth Flight.
3. Raise Size or Strength if the push is hard to see.

## In more detail

The pointer of a web page as a small map: where it has been, fading, and which way it moved. Wire it into a Push map to push smoke and particles. In the editor a gentle made-up stroke draws it.

## Settings

- **Live tick**: Text.
- **Size**: Part of the picture height. Starts at 0.11. Goes from 0.03 to 0.4.
- **Strength**: Starts at 1. Goes from 0 to 3.
- **Taps** _(advanced)_: Wire Page Input Taps: each time it counts up, a burst goes out at Tap X and Tap Y. Starts at 0. At least 0.
- **Tap X** _(advanced)_: Wire Page Input Tap X. Starts at 0. Goes from -1 to 1.
- **Tap Y** _(advanced)_: Wire Page Input Tap Y. Starts at 0. Goes from -1 to 1.
- **Fade speed**: How fast the mark goes away. Starts at 0.3. Goes from 0.05 to 4.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Push map](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Page Input](page-input.md)
- [Cloud Tunnel](cloud-tunnel.md)
- [Depth Flight](depth-flight.md)

## See it working

These templates use it. Open one and press play.

- **Fall through pictures** (template): Scroll down and fall through your pictures: cloud gathers, each turns sharp, and you fly through it into the next.
- **Live portfolio page** (template): A whole portfolio website you fall through: your name, your projects over the moving pictures, a page for each, a drifting index and an About page. Press Export website.
