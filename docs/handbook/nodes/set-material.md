# Set Material

_Points_

Marks every point as liquid, sand, snow, jelly, metal or foam, with a few simple settings for how it behaves. It can also make them turn into another material later.

## How to use

1. Wire points in. To Points with Where set to Fill the inside makes a solid block of them.
2. Pick the material: Liquid, Sand, Snow, Jelly, Metal or Foam, and slide the settings that appear.
3. To make it melt or crumble, open Changes into, pick what it turns into and when: after a while, when moving fast, when stretched or when hit hard.
4. Wire the Points output into Material Solver, then Draw Points to see it.

## In more detail

Says what points are made of: liquid, sand, snow, jelly, metal or foam. Wire points in (for example To Points with Fill the inside) and pick the material; a simulation can then make them pour, pile up, pack, wobble, dent or clump. Under Changes into you can make them turn into another material later: melt, crumble or tear. The points get a matching colour so you can tell them apart.

## Settings

- **Material**: What the points are made of. Choices: Liquid; Sand; Snow; Jelly; Metal; Foam. Starts as Sand.
- **Splashiness**: Low is calm and smooth, high is lively splashes and spray. Starts at 0.6. Goes from 0 to 1.
- **Thickness**: Low is like water, high is like honey. Starts at 0.1. Goes from 0 to 1.
- **Pile steepness**: Low spreads flat like dry sand, high makes steep piles like wet sand. Starts at 0.5. Goes from 0 to 1.
- **Clumping**: How much the grains stick together in lumps. Starts at 0.1. Goes from 0 to 1.
- **Hardness**: Low is fluffy powder, high is packed like a snowball. Starts at 0.5. Goes from 0 to 1.
- **Stiffness**: Low is soft and squashy, high is firm. Starts at 0.4. Goes from 0 to 1.
- **Wobble**: Low settles quickly, high keeps jiggling. Starts at 0.6. Goes from 0 to 1.
- **Strength**: Low is a little springy, high is rigid. Very stiff metal needs small steps, so Draft detail keeps it stiffer. Starts at 0.6. Goes from 0 to 1.
- **Give**: Low is hard to dent. High bends easily, and it stays bent: it does not spring back. Starts at 0.5. Goes from 0 to 1.
- **Firmness**: Low is soft and airy, high is firm. Starts at 0.4. Goes from 0 to 1.
- **Stickiness**: Low slumps and runs a little, high clumps and holds its heap for long. Starts at 0.5. Goes from 0 to 1.
- **Color the points**: On: the points get a color that fits the material (blue, tan, white, pink, grey, cream), and take the new color when they change. Off: they keep the colors they came with. A switch, on to start with.
- **Changes into**: What each point turns into later, once. It then uses that material with its usual settings (sand turns into loose dry sand). Nothing: they stay as they are. Choices: Nothing; Liquid; Sand; Snow; Jelly; Metal; Foam. Starts as Nothing.
- **When**: What makes a point change. Stretched works best on jelly and foam. Hit hard counts the speed lost in knocks, so a fall counts and resting does not. Choices: After a while; When moving fast; When stretched; When hit hard. Starts as After a while.
- **Seconds**: How long after the simulation starts. Starts at 1.5 seconds. Goes from 0 to 60.
- **How fast**: Low changes at a walking pace, high only when flying. Starts at 0.3. Goes from 0 to 1.
- **How stretched**: Low tears when pulled a little, high only when pulled a lot. Starts at 0.3. Goes from 0 to 1.
- **How hard a hit**: Low changes from a small knock, high only from a big fall. Knocks add up, so a bouncing object changes sooner. Starts at 0.2. Goes from 0 to 1.
- **Spread** _(advanced)_: Every point gets its own limit. 0 changes everything at once, 1 changes them one by one over a long time. Starts at 0.3. Goes from 0 to 1.

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Wires out

- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Connect next

- [Material Solver](simulate-materials.md)
- [To Points](to-points.md)
- [Draw Points](draw-points.md)

## See it working

These templates use it. Open one and press play.

- **Crumbling Statue** (template): A stone figure made of points stands for a second, then crumbles into a pile of sand. Swap the figure for any 3D object.
- **Bead Ball** (template): A ball of shiny beads drops, bounces and wobbles like jelly. Change Stiffness on Bouncy jelly.
- **Sand and water** (template): A cube of sand and a ball of water fall onto each other. Change what each is made of on Set Material.
