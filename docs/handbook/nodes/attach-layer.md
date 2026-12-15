# Attach Layer

_Composite_

Attaches a depth map, normals, an object matte or motion to a picture so it travels along the wire with it.

## How to use

1. Wire the picture into Image and the extra picture (for example a depth map from Depth from Picture) into Layer picture.
2. Pick what the extra picture is in the Layer setting.
3. Wire Image on to the next nodes. The viewer names the layers next to the node name.
4. To use a layer as a picture again, add Pick Layer.

## Needs to be wired

- **Image** _(needed)_: Wire the picture here.
- **Layer picture** _(needed)_: Wire the depth map, normals or matte here.

## In more detail

Attaches a depth map, normals, an object matte or motion to a picture, so the extra picture travels with it along the wire (colour work in between keeps it). Pick Layer takes it out again.

## Settings

- **Layer**: What the picture wired into Layer picture is: a depth map, normals, an object matte or motion. Choices: Depth; Normals; Matte; Motion. Starts as Depth.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Layer picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Pick Layer](pick-layer.md)
- [Depth from Picture](depth-estimate.md)
- [AI Depth](depth-ai.md)
