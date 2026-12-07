# Smooth Terrain

_Terrain_

Makes the land softer and rounder.

## How to use

1. Wire a terrain into Terrain and this node’s Terrain onward.
2. Raise Amount for softer, rounder land.

## Needs to be wired

- **Terrain** _(needed)_: The land to soften.

## In more detail

Softens the land: takes away small bumps and sharp edges, like snow or time smoothing it over.

## Settings

- **Amount**: 0 = unchanged, 1 = very soft. Starts at 0.3. Goes from 0 to 1.

## Wires in

- [Terrain](../wires/terrain.md) _(needed)_: A landscape height map.

## Wires out

- [Terrain](../wires/terrain.md): A landscape height map.
- [Preview](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Crumble](terrain-crumble.md)
- [Erosion](terrain-erosion.md)
- [Terrain 3D](terrain-3d.md)
