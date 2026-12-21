# Material Solver

_Points_

Runs liquid, sand, snow, jelly, metal and foam points together on the graphics card, frame by frame. With nothing wired it plays a demo.

## How to use

1. Add a 3D Object, then To Points with Where set to Fill the inside.
2. Add Set Material and pick Liquid, Sand, Snow, Jelly, Metal or Foam.
3. Wire it into Material Solver, then Draw Points to see it. For liquid that looks like water, wire Liquid only into Liquid Surface and Everything else into Draw Points.
4. Quick ways: select the 3D Object, open Do more and press Turn into sand. To put a ball, box, cup or paddle in the way, click Material Solver and tick it under Things in the way (up to 8; moving ones push).

## In more detail

Makes liquid, sand, snow, jelly, metal and foam points move and touch each other: water pours and splashes, sand piles up, snow packs, jelly wobbles, metal bends and keeps its dent, foam holds a heap and then slumps. Add it and a demo plays (liquid falling beside sand). Wire points in (use Set Material to say what they are made of) to simulate your own. Draw Points after it shows them; for a smooth liquid surface wire the Liquid only output into Liquid Surface. To put 3D objects in the way (a ball to roll through sand, a cup to hold water, a paddle to stir), tick them under Things in the way. Everything is calculated on the graphics card.

## Settings

- **Gravity**: How hard everything is pulled down. 0 = it floats. Starts at 9.8. Goes from -50 to 50.
- **Floor**: A floor that nothing falls through. 1 unit below the middle, where a default 3D Object stands. A switch, on to start with.
- **Floor height**: How high the floor is. Starts at -1. Goes from -20 to 20.
- **Detail**: How fine the calculation is. Draft is the quickest and a bit blobby, Fine is slower and sharper. More points (To Points) give more detail too. Choices: Draft; Good; Fine. Starts as Good.
- **Simulation**: Live calculates as you play. Use cache plays back a stored calculation (pressing Cache simulation in the panel switches to it for you): smooth even for many points, and the camera can still move. If anything changed since, it shows live again until you cache again. Choices: Live; Use cache. Starts as Live.
- **Speed of time** _(advanced)_: 1 = real time. Lower is slow motion, higher is fast forward. Starts at 1. Goes from 0.1 to 4.
- **Floor friction** _(advanced)_: How much the floor grips. 0 = ice, 1 = rough. Starts at 0.4. Goes from 0 to 2.
- **Walls** _(advanced)_: Keep everything inside a box around where it starts, like a tank. Off: the box is wider, but things still stop at its edge. A switch, off to start with.
- **Box size** _(advanced)_: How big the box is, in times the size of the start shape. Starts at 2. Goes from 1 to 8.
- **Split off liquid** _(advanced)_: Adds two outputs: Liquid only and Everything else. Wire Liquid only into Liquid Surface for a smooth water surface, and Everything else into Draw Points for the sand, snow and jelly. A switch, off to start with.
- **Seed** _(advanced)_: Reserved for a different random start. Same number = same result. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Rest when still** _(advanced)_: Sand, snow and the like that have stopped moving are left alone until something bumps them, so a pile that has settled costs almost nothing. Off by default: it saves a lot only when most of the picture sits still, and a resting pile is frozen a hair early. A switch, off to start with.
- **Grip**: How much the material sticks to the things in the way. 0 = it slides off them, 1 = it sticks. Starts at 0.5. Goes from 0 to 1.
- **Push strength** _(advanced)_: How hard a moving thing pushes the material. 1 = as fast as the thing goes, 0 = things only block, they never push. Starts at 1. Goes from 0 to 4.

## Wires in

- [Points](../wires/points.md) _(optional)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Things in the way](../wires/model.md) _(optional)_: A real 3D model made of meshes. Takes several wires.

## Wires out

- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Picture](../wires/image.md): A picture (one frame of a picture or video).
- [Liquid only](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Everything else](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Connect next

- [Set Material](set-material.md)
- [To Points](to-points.md)
- [Draw Points](draw-points.md)
- [Liquid Surface](liquid-surface.md)
- [Simulate Points](simulate-points.md)

## See it working

These templates use it. Open one and press play.

- **Crumbling Statue** (template): A stone figure made of points stands for a second, then crumbles into a pile of sand. Swap the figure for any 3D object.
- **Bead Ball** (template): A ball of shiny beads drops, bounces and wobbles like jelly. Change Stiffness on Bouncy jelly.
- **Sand and water** (template): A cube of sand and a ball of water fall onto each other. Change what each is made of on Set Material.
