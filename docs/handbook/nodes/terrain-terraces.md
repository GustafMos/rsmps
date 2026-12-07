# Terraces

_Terrain_

Turns smooth slopes into a staircase of flat ledges.

## How to use

1. Wire a terrain into Terrain and Terraces’ Terrain into Terrain 3D.
2. Steps sets how many ledges there are from bottom to top; Sharpness makes them crisp or soft.

## Needs to be wired

- **Terrain** _(needed)_: The land to cut into steps.

## In more detail

Cuts the slopes into flat steps, like rice terraces, mesas or layered rock.

## Settings

- **Steps**: How many ledges from the lowest ground to the highest peak. Starts at 8. Goes from 1 to 60, whole numbers only.
- **Sharpness**: 0 = gentle bumps, 1 = flat ledges with steep walls. Starts at 0.7. Goes from 0 to 1.

## Wires in

- [Terrain](../wires/terrain.md) _(needed)_: A landscape height map.

## Wires out

- [Terrain](../wires/terrain.md): A landscape height map.
- [Preview](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Mountains](terrain-mountains.md)
- [Crumble](terrain-crumble.md)
- [Terrain 3D](terrain-3d.md)
