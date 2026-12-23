# Mix Material

_Generate_

Mixes two materials, by a slider or place by place with a picture. Rust on steel, moss on brick, paint worn off wood.

## How to use

1. Wire a Material into A and another into B, then the Material output into a 3D Object.
2. Wire a picture (Texture Noise) into Mix: black shows A, white shows B.
3. With a Height map on both, raise Blend by height: the higher surface breaks through at the edges.

## Needs to be wired

- **A** _(needed)_: Wire a Material here.
- **B** _(needed)_: Wire a second Material here.

## In more detail

Two materials in one: by a slider, or place by place with a picture or mask (black = A, white = B), such as rust patches on steel or moss on brick. Put several in a row for more layers. The result is a Physical material; Toon, Hologram, Matcap and Wire grid give only their color.

## Settings

- **Mix**: 0 = all A, 1 = all B. A picture or mask wired here decides it pixel by pixel over one texture tile: black = A, white = B. Settings without a picture of their own, such as IOR and tints, take the average. Starts at 0.5. Goes from 0 to 1.
- **Blend by height**: Where both materials have a Height map, the higher one wins near the edge of the mix. Starts at 0.5. Goes from 0 to 1.
- **Fill low spots**: B lies on A like water: Mix is its level, so joints and dents fill first and the tops stay dry longest. Needs a Height map on A. 0 = off. Starts at 0. Goes from 0 to 1.
- **Puddles mirror**: For water over a ground: a 3D Scene's Reflections mirrors in the smooth places, even where the ground itself is rough or bumped. A switch, off to start with.

## Wires in

- [A](../wires/material.md) _(optional)_: What the surface of a 3D object looks like (color, shine, texture).
- [B](../wires/material.md) _(optional)_: What the surface of a 3D object looks like (color, shine, texture).

## Wires out

- [Material](../wires/material.md): What the surface of a 3D object looks like (color, shine, texture).

## Connect next

- [Material](material.md)
- [Texture Noise](texture-noise.md)
- [Texture Tiles](texture-tiles.md)
