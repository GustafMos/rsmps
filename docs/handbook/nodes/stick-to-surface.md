# Stick to Surface

_Points_

Moves every point onto the surface of a 3D model, so a loose cloud of dots takes the shape of the model.

## How to use

1. Wire Points into Points (for example from To Points) and a 3D Model into 3D Model (for example a 3D Object). The dots snap onto the model at once.
2. Move to chooses how: the Closest spot, Straight down (like rain landing on it) or Along its facing. Amount blends from where they were (0) to fully on the surface (1): animate it to make the points fly in.
3. Each point turns to face away from the surface. Tick Take its color to paint the points with the colors of the model. Lift off keeps them a little above it.
4. Wire the Points output into Draw Points or Copy to Points. Tick Only selected to move only points picked with Select Points.

## Needs to be wired

- **Points** _(needed)_: Wire Points in (for example from To Points).
- **3D Model** _(needed)_: Wire the 3D Model the points should land on (for example a 3D Object).

## In more detail

Makes points land on a 3D model: each one moves to the closest spot on its surface (or straight down onto it) and turns to face away from it. A cloud of dots wraps itself around a sphere, drapes over a rock or sits on a landscape.

## Settings

- **Move to**: Closest spot: the nearest place on the model. Straight down: drops onto the model from above (points with nothing under them stay put). Along its facing: moves the way the point faces (points that face nowhere go down). Choices: Closest spot; Straight down; Along its facing. Starts as Closest spot.
- **Amount**: 0 = the points stay where they are. 1 = all the way onto the surface. In between they are part way. Starts at 1. Goes from 0 to 1.
- **Lift off**: How far above the surface the points sit, in scene units. Negative sinks them in. Starts at 0. Goes from -10 to 10.
- **Face away**: On: each point turns to face away from the surface (its direction value). Off: it keeps the way it faced. A switch, on to start with.
- **Take its color**: On: each point takes the color of the model where it lands. A switch, off to start with.
- **Take texture spot** _(advanced)_: On: each point takes the spot of the model's picture (texture) where it lands, so later nodes can read it. A switch, off to start with.
- **Longest reach** _(advanced)_: Points farther from the model than this stay where they are. 0 = no limit. Starts at 0. Goes from 0 to 1000.
- **Only selected**: On: only points picked with Select Points are changed (a soft pick changes them less). The others stay exactly as they are. A switch, off to start with.
- **Selection name** _(advanced)_: Which pick to use, when you made more than one with Select Points. Normally leave it as it is. Text, starting as "selected".

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [3D Model](../wires/model.md) _(needed)_: A real 3D model made of meshes.

## Wires out

- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Picture](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [To Points](to-points.md)
- [Select Points](select-points.md)
- [Copy to Points](copies-on-points.md)
- [Draw Points](draw-points.md)
