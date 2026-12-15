# Metaballs

_Points_

Melts points together into one soft, blobby solid shape you can see at once and use like any other shape.

## How to use

1. Wire points into Points (for example from To Points). A picture of the blob shows right away.
2. Smoothness is how much close points melt into each other: low keeps separate balls, high makes one smooth body. Size makes every ball bigger or smaller.
3. Wire the Shape output into an SDF Scene (or SDF Combine, SDF Modify) to light, move and combine it. Each point's Color paints the blob.
4. Up to 20,000 points are used; with more, every few are skipped. Detail (Show more) sets how fine the blob is.

## Needs to be wired

- **Points** _(needed)_: Wire points in, for example from To Points.

## In more detail

Turns points into one soft, blobby solid shape: every point is a ball the size of the point, and the balls melt together. Wire the Shape output into an SDF Scene or SDF Combine like any other shape.

## Settings

- **Smoothness**: How much close balls melt into each other. 0 keeps them as separate balls that just touch, 1 melts them into one smooth body. Starts at 0.6. Goes from 0 to 1.
- **Size**: Makes every ball bigger or smaller. 1 is a ball that fits the gap between points, so a cloud of points becomes one solid. Starts at 1. Goes from 0.1 to 4.
- **Detail** _(advanced)_: How fine the blob is (the number of tiny cells across it). Higher is smoother but slower to make. Choices: Low; Normal; High; Very high. Starts as Normal.

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Wires out

- [Shape](../wires/sdf.md): A solid 3D shape made from math (it can be combined and carved).
- [Picture](../wires/image.md): A picture (one frame of a picture or video).
- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Connect next

- [To Points](to-points.md)
- [Liquid Surface](liquid-surface.md)
- [SDF Scene](sdf-scene.md)
- [SDF Combine](sdf-combine.md)
