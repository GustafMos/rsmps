# Height Map Picture

_Terrain_

Turns the land into a grey picture of its heights that you can export like any other picture.

## How to use

1. Wire a terrain into Terrain. The viewer shows the height picture.
2. Wire Picture into an Output to save it. Lowest and Highest set which heights become black and white.

## Needs to be wired

- **Terrain** _(needed)_: The land to turn into a picture.

## In more detail

The terrain as a black-and-white picture (black = lowest, white = highest), to export or to use in other 3D programs and game engines.

## Settings

- **Lowest**: This height and below is black. Starts at 0. Goes from -1 to 2.
- **Highest**: This height and above is white. Starts at 1. Goes from -1 to 2.

## Wires in

- [Terrain](../wires/terrain.md) _(needed)_: A landscape height map.

## Wires out

- [Picture](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Picture to Terrain](picture-to-terrain.md)
- [Terrain 3D](terrain-3d.md)
