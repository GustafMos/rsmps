# Stack Layers

_Composite_

Layer many images on top of each other. The top row of the list is drawn on top, the bottom row sets the size. Each layer has a blend mode, opacity and an eye.

## How to use

1. Wire pictures into Layers. The first one is the bottom and sets the size; each new one goes on top.
2. In the panel, give each layer a Blend mode and Opacity, or tap its eye to hide it. Its Mask button hides parts of it; Group with layer below packs layers into one row.
3. Use the Image output: wire it into the next effect, or into Output to see the result.
4. Playing choppy? Open Do more and press Cache this shot: it stores every frame so the shot plays smoothly.

## Settings

- **Top size**: Choices: Fit inside; Fill; Stretch. Starts as Fit inside.
- **Upper opacity**: For every layer above the bottom one that has no opacity of its own. Starts at 1. Goes from 0 to 1.
- **layers**: Set it in the panel and watch what changes.

## Wires in

- [Layers](../wires/image.md) _(optional)_: A picture (one frame of a picture or video). Takes several wires.
- [Top mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Layer masks](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes). Takes several wires.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Merge](merge.md)
- [Depth Slice](depth-slice.md)
- [Parallax](parallax.md)

## See it working

These templates use it. Open one and press play.

- **Touch the wall** (template): Touch any phone, tablet or monitor of a Screen Wall and a ring follows your finger across all the screens. Scan the code on each screen, then touch one.
- **Projector Camera: map a box** (template): Light a real box from its 3D model. Select the Projector Camera, tap 6 corners in Pick, switch to Aim and drag each cross onto the real corner.
- **Broken Broadcast** (template): A head in side light and drifting smoke, seen as a failing video signal: streaks, leaking blue light and torn lines. Loops exactly. Swap the made head for your own portrait.
