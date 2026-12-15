# Pick Layer

_Composite_

Takes one extra layer (depth, normals, matte or motion) off a picture and gives it as a normal picture.

## How to use

1. Wire a picture that carries layers into Image. The viewer names them next to the node name.
2. Pick the layer in the Layer setting.
3. Wire Image on to Output, a Depth of Field or any node that wants that picture.

## Needs to be wired

- **Image** _(needed)_: Wire a picture that carries layers here.

## In more detail

Takes a depth map, normals, an object matte or motion that travels with a picture and gives it as a normal picture.

## Settings

- **Layer**: Which layer of the picture to take. Choices: Depth; Normals; Matte; Motion. Starts as Depth.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Attach Layer](attach-layer.md)
- [Depth from Picture](depth-estimate.md)
- [Depth Convert](depth-convert.md)
