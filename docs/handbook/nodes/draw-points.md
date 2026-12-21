# Draw Points

_Points_

Shows points as a picture. Each dot gets the colour and size of its point.

## How to use

1. Wire Points into it (from To Points, or from any node that makes or moves points).
2. Pick a Look: round dots, squares, solid cubes, or a Picture on every point (then wire a picture into Dot picture).
3. Raise Size to make the dots bigger, Glow for a soft halo, Fade with distance to make far dots dimmer.
4. Optional: wire a Camera into it to look from another side or fly through. Without one, the points are shown from the front.

## Needs to be wired

- **Points** _(needed)_: Wire Points in (for example from To Points).

## In more detail

Draws points as a picture: round dots, squares, cubes or a little picture for each point, in the colour of the point, with an optional glow and fading with distance. Wire a Camera to look from another side.

## Settings

- **Look**: Cubes draws a little solid box for each point, near ones hiding far ones. Picture puts the picture wired into Dot picture on every point. Choices: Round dots; Squares; Picture; Solid cubes. Starts as Round dots.
- **Size**: Multiplies every point's own size. 1 = about as big as the gap between points. Starts at 1. Goes from 0 to 20.
- **Glow**: A soft light around each dot. 0 = none. Starts at 0. Goes from 0 to 5.
- **Glow mixing**: How glows of crowded dots mix. Soft keeps each dot's color; Add light piles the light up and can turn crowded edges white. Choices: Soft; Add light. Starts as Soft.
- **Fade with distance**: How much farther dots fade away. 0 = no fade. Starts at 0. Goes from 0 to 1.

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Dot picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [To Points](to-points.md)
- [From Points](from-points.md)

## See it working

These templates use it. Open one and press play.

- **Crumbling Statue** (template): A stone figure made of points stands for a second, then crumbles into a pile of sand. Swap the figure for any 3D object.
- **Sand and water** (template): A cube of sand and a ball of water fall onto each other. Change what each is made of on Set Material.
- **Ball through sand** (template): A ball rolls sideways through a pile of sand and pushes it aside. Click Material Solver: the ball is ticked under Things in the way.
