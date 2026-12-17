# Stack Layers

_Composite_

Layer many images on top of each other. The list reads like a layer panel: the top row is drawn on top, the bottom row sits underneath and sets the output size.

## How to use

1. It already works on its own. To feed it, wire a picture into Layers.
2. Change Top size and Opacity in the panel until it looks right.
3. Use the Image output: wire it into the next effect, or into Output to see the result.
4. Playing choppy? Open Do more and press Cache this shot: it stores every frame so the shot plays smoothly.

## In more detail

Layer many images on top of each other. The list reads like a layer panel: the top row is drawn on top, the bottom row sits underneath and sets the output size. Each upper layer is fitted onto it.

## Settings

- **Top size**: Choices: Fit inside; Fill; Stretch. Starts as Fit inside.
- **Opacity**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Layers](../wires/image.md) _(optional)_: A picture (one frame of a picture or video). Takes several wires.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Merge](merge.md)
- [Depth Slice](depth-slice.md)
- [Parallax](parallax.md)

## See it working

These templates use it. Open one and press play.

- **Touch the wall** (template): Touch a phone, tablet or monitor of a Screen Wall and a ring follows your finger across all the screens. Scan the code on each screen, then touch any of them. Wire Screen Touch's Position into anything that should follow a finger.
- **Projector Camera: map a box** (template): Light a real box from its 3D model. Select the Projector Camera, tap 6 corners in Pick, switch to Aim and drag each cross onto the real corner.
- **Things floating in water** (template): A box of water with a cube that floats and a ball that sinks. Press play. Select the cube or the ball and open Put in liquid to change what it does.
