# To Points

_Points_

Makes points from something you already have: a 3D model, a solid shape, a path, a landscape or a picture.

## How to use

1. Pick what to make points from (a picture, a 3D model, a solid shape, a path or a landscape) and wire it into the socket that appears. With nothing wired you get a ball of points.
2. For a 3D Model or a solid shape pick Where: on its skin, or Fill the inside (then say how many points). A model can also give a point at every corner. Filling a model needs it closed, and makes the points a simulation of sand, snow or water starts from.
3. For a Picture, Pixel spacing sets how many points you get: a bigger number means fewer, bigger points. 0 keeps it light by itself. Where on picture can limit them to the edges of its shape, or only the edges that face up.
4. Wire the Points output into Draw Points to see the dots, or into From Points to turn them back into a model or a path.

## In more detail

Turns a 3D model, a solid shape, a path, a landscape or a picture into points: a cloud of dots that each carry a colour, a direction and a size. Wire the points into Draw Points to see them, or into the Points nodes to move, colour and delete them. With nothing wired it makes a ball of points to play with.

## Settings

- **Make points from**: Shows the socket for that kind of thing. Anything already wired keeps its socket, and a wire still wins over this choice. Choices: A picture; A 3D model; A solid shape; A path; A landscape. Starts as A picture.
- **Where on model**: For a 3D Model: points spread evenly over its surface, a point at every corner, or points filling the whole inside like a solid block (the model must be closed, without holes). Fill the inside is what a simulation of sand, snow or water needs. Choices: Spread over the surface; Corners; Fill the inside. Starts as Spread over the surface.
- **Where on shape**: For a solid shape: points spread evenly over its skin, or points filling the whole inside like a solid block. Choices: On the skin; Fill the inside. Starts as On the skin.
- **How many points**: Used when the points are spread over a surface or fill the inside. More points look finer but take longer. Starts at 5000. At least 1.
- **Seed** _(advanced)_: A different seed spreads the points differently. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Where on picture**: Every pixel: points all over the picture. Edges: only along the border of its shape. Top edges: only along the parts of that border that face up, where rain would land. Brighter parts more: points all over the picture, thicker where it is bright and thin where it is dark (a good place to start a flow from). The shape is the picture's transparency, or its brightness when it has none. Edge points carry the direction pointing away from the shape. Choices: Every pixel; Edges; Top edges; Brighter parts more. Starts as Every pixel.
- **Pixel spacing**: For a Picture: one point for every this many pixels (along the edge, with Edges or Top edges). 0 = automatic (at most about 250,000 points). Starts at 0. Goes from 0 to 64, whole numbers only.
- **Landscape detail** _(advanced)_: For a Landscape: points along each side (160 means 160 x 160 points). Starts at 160. Goes from 8 to 400, whole numbers only.

## Wires in

- [3D Model](../wires/model.md) _(optional)_: A real 3D model made of meshes.
- [Shape](../wires/sdf.md) _(optional)_: A solid 3D shape made from math (it can be combined and carved).
- [Path](../wires/path.md) _(optional)_: A curve or route through space (drawn on the picture or a 3D path) that things can follow.
- [Landscape](../wires/terrain.md) _(optional)_: A landscape height map.
- [Picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Picture](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Draw Points](draw-points.md)
- [From Points](from-points.md)

## See it working

These templates use it. Open one and press play.

- **Lines between nearby dots** (template): A ball of dots joined by thin glowing lines, like a constellation or a network. Change Links per point on Join Nearby Points, or swap the ball for your own model or picture.
- **Sand and water** (template): A cube of sand and a ball of water fall onto each other. Change what each is made of on Set Material.
- **Ball through sand** (template): A ball rolls sideways through a pile of sand and pushes it aside. Click Simulate Materials: the ball is ticked under Things in the way.
