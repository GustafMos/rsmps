# Crumble

_Terrain_

Lets every slope that is steeper than you allow crumble and slide down, piling up loose rock at its foot.

## How to use

1. Wire a terrain into Terrain, and Crumble’s Terrain into Terrain 3D (or into Erosion).
2. Steepest slope is the steepest the ground may stay: lower it for gentle scree slopes.
3. Amount is how far the crumbling goes: low leaves some cliffs standing.
4. Putting two lands side by side (Move X 0 and 1)? Tick Seamless edges under Advanced so the crumbling carries across the edge. Very big lands (Ultra, Huge) always do this.

## Needs to be wired

- **Terrain** _(needed)_: The land to crumble, e.g. from Mountains.

## In more detail

Rock that is too steep crumbles and slides down into loose slopes of scree. Softens cliffs and spikes into natural, stable slopes.

## Settings

- **Steepest slope**: Ground steeper than this crumbles. Loose rock rests at about 35°. Starts at 35 degrees. Goes from 5 to 80.
- **Amount**: How far the crumbling goes. 1 = every slope ends up no steeper than the limit. Starts at 0.6. Goes from 0 to 1.
- **Seamless edges** _(advanced)_: Turn on when this land sits next to another chunk (Move X 1, Move Y 1 ...): the crumbling then carries across the edge with no seam. Takes about 4 to 9 times longer. Very big lands do it automatically. A switch, off to start with.

## Wires in

- [Terrain](../wires/terrain.md) _(needed)_: A landscape height map.

## Wires out

- [Terrain](../wires/terrain.md): A landscape height map.
- [Preview](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Erosion](terrain-erosion.md)
- [Mountains](terrain-mountains.md)
- [Terrain 3D](terrain-3d.md)
