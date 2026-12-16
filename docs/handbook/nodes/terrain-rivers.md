# Rivers

_Terrain_

Finds the paths water would take down your land and carves a river bed along them. Streams join and get wider and deeper downstream.

## How to use

1. Wire a terrain (Mountains is a good start) into Terrain, and Rivers’ Terrain into Terrain 3D.
2. Amount of rivers: low gives a few big rivers, high gives many small streams. Width and Depth shape the river bed. Meander makes the rivers wind more on flat ground. Seed gives a different winding.
3. To colour the water, wire River mask into the River input of Terrain Colors (or any picture effect’s Mask). Wet mask is the wider, softer strip of river banks.
4. Terrain 3D’s Water input is one flat water level (Water Surface), so it floods low ground rather than filling the river beds. Use the River mask for river colour.

## Needs to be wired

- **Terrain** _(needed)_: The land to dig rivers into, e.g. from Mountains.

## In more detail

Digs rivers into the land where rain would gather and run downhill: small streams high up that grow into wide rivers below. Also gives a River mask for colouring the water.

## Settings

- **Amount of rivers**: Low: one or two big rivers. High: many streams feeding them. Starts at 0.42. Goes from 0 to 1.
- **River width**: How wide the rivers are. The biggest rivers are wider than the small streams. Starts at 0.65. Goes from 0 to 1.
- **Depth**: How deep the river beds are cut. 0 = the land is not changed. Starts at 0.5. Goes from 0 to 1.
- **Meander**: How much the rivers wind on flat ground. 0 = straight down the steepest way. Starts at 0.3. Goes from 0 to 1.
- **Seed**: Another number gives a different winding of the rivers. Starts at 1. Goes from 0 to 9999, whole numbers only.

## Wires in

- [Terrain](../wires/terrain.md) _(needed)_: A landscape height map.

## Wires out

- [Terrain](../wires/terrain.md): A landscape height map.
- [River mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).
- [Wet mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).
- [Preview](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Mountains](terrain-mountains.md)
- [Erosion](terrain-erosion.md)
- [Terrain 3D](terrain-3d.md)
- [Terrain Colors](land-colors.md)
