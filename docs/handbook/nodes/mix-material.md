# Mix Material

_Generate_

Mixes two materials: by a slider, by a picture, or by the shape of the model. Rust on steel, moss on brick, paint worn off edges.

## How to use

1. Wire a Material into A and another into B, then the Material output into a 3D Object.
2. Wire a picture (Texture Noise) into Mix: black shows A, white shows B.
3. With a Height map on both, raise Blend by height: the higher surface breaks through at the edges.
4. For worn edges or dirt that follow the model's shape, wire a Wear Mask into Where.

## Needs to be wired

- **A** _(needed)_: Wire a Material here.
- **B** _(needed)_: Wire a second Material here.

## In more detail

Two materials in one: by a slider, place by place with a picture or mask (black = A, white = B), or by the shape of the model with a Wear Mask wired into Where: worn edges, dirt in corners, moss on top. Put several in a row for more layers. The result is a Physical material; Toon, Hologram, Matcap and Wire grid give only their color. Layers placed by shape show in the 3D Scene, normal and Raytraced; Edge height shows in the normal picture only.

## Settings

- **Mix**: 0 = all A, 1 = all B. A picture or mask wired here decides it pixel by pixel over one texture tile: black = A, white = B. Settings without a picture of their own, such as IOR and tints, take the average. Starts at 0.5. Goes from 0 to 1.
- **Blend by height**: Where both materials have a Height map, the higher one wins near the edge of the mix. With Where wired, the Height map of the material underneath shapes the border. Starts at 0.5. Goes from 0 to 1.
- **Edge height**: Above 0, B lies on top of A with a thick edge, like moss, snow or mud. Below 0 it lies deeper, like paint chipped down to the metal. 0 = flat. In scene units. Starts at 0. Goes from -0.2 to 0.2.
- **Fill low spots**: B lies on A like water: Mix is its level, so joints and dents fill first and the tops stay dry longest. Needs a Height map on A. 0 = off. Starts at 0. Goes from 0 to 1.
- **Puddles mirror**: For water over a ground: a 3D Scene's Reflections mirrors in the smooth places, even where the ground itself is rough or bumped. A switch, off to start with.

## Wires in

- [A](../wires/material.md) _(optional)_: What the surface of a 3D object looks like (color, shine, texture).
- [B](../wires/material.md) _(optional)_: What the surface of a 3D object looks like (color, shine, texture).
- [Where](../wires/surface.md) _(optional)_: Which places of a 3D model are worn, dirty or overgrown (edges, corners, tops), worked out from its shape on whatever model it reaches.

## Wires out

- [Material](../wires/material.md): What the surface of a 3D object looks like (color, shine, texture).

## Connect next

- [Material](material.md)
- [Wear Mask](wear-mask.md)
- [Texture Noise](texture-noise.md)
- [Texture Tiles](texture-tiles.md)

## See it working

These templates use it. Open one and press play.

- **Worn and mossy** (template): A stone block with moss and small leaves on top and dirt in its corners, placed by its shape. Change the shape on the 3D Modeler and the moss follows.
