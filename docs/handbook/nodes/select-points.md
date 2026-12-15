# Select Points

_Points_

Marks some points as picked. The picked points show bright blue and the rest grey, so you see right away what you picked. The pick travels with the points.

## How to use

1. Wire points (or a 3D model, path or terrain) into Points. A ball of the points is picked straight away.
2. Pick a rule under Pick: a ball or box, a random share, a value, a mask picture, a direction, every few points, or the top or bottom part.
3. Move the ball or box with Centre and change its size until the blue part is where you want it. Use How and Flip to build up a pick over several Select Points.
4. In the next node (for example Jitter), tick Only selected. Only the blue points change.

## Needs to be wired

- **Points** _(needed)_: Wire Points in (for example from To Points).

## In more detail

Picks some of the points (inside a ball or box, a random share, by a value, by a mask picture, facing a direction, every few points, or the top part) and shows them in blue. Nodes after it can then change only those.

## Settings

- **Pick**: Choices: Inside a ball; Inside a box; A random share; By a value; By a mask picture; Facing a direction; Every few points; The top or bottom part. Starts as Inside a ball.
- **How**: Replace starts a fresh pick. The others combine this pick with the one the points already carry. Choices: Start a new pick; Add to the pick; Take away from the pick; Only where both agree. Starts as Start a new pick.
- **Flip**: Swap picked and not picked. A switch, off to start with.
- **Centre X**: Sideways, from the middle of the points. 1 = as far as the points reach. Starts at 0.3. Goes from -4 to 4.
- **Centre Y**: Up, from the middle of the points. 1 = as far as the points reach. Starts at 0.3. Goes from -4 to 4.
- **Centre Z**: Toward you, from the middle of the points. 1 = as far as the points reach. Starts at 0.6. Goes from -4 to 4.
- **Radius**: Size of the ball. 1 = as far as the points reach from their middle. Starts at 0.7. Goes from 0 to 8.
- **Half width**: Starts at 0.5. Goes from 0 to 8.
- **Half height**: Starts at 0.5. Goes from 0 to 8.
- **Half depth**: Starts at 0.5. Goes from 0 to 8.
- **Share**: 0.3 picks about a third (a random share), or the top / bottom third of the height. Starts at 0.3. Goes from 0 to 1.
- **Which end**: Choices: Top; Bottom. Starts as Top.
- **Seed**: A different number picks different points. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Value name**: The name of a value the points carry, for example size, or one made with Set Attribute. Text, starting as "size".
- **Pick points**: Choices: Above the number; Below the number. Starts as Above the number.
- **Number**: Starts at 0.1. Goes from -1000 to 1000.
- **Direction X**: Starts at 0. Goes from -1 to 1.
- **Direction Y**: 1 = up. Starts at 1. Goes from -1 to 1.
- **Direction Z**: Starts at 0. Goes from -1 to 1.
- **Spread**: How far a point may turn away from the direction and still be picked. Needs points that know which way they face. Starts at 60 degrees. Goes from 0 to 180.
- **Every**: 4 picks the first point, then every fourth one. Starts at 4. Goes from 1 to 1000, whole numbers only.
- **Soft edge** _(advanced)_: 0 = a sharp edge. Higher fades the pick out over the edge, so later nodes change those points only a little. Starts at 0. Goes from 0 to 1.
- **Selection name** _(advanced)_: Normally leave as it is. Give a second Select Points another name to keep several picks on the same points. Text, starting as "selected".

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Mask picture](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Picture](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Jitter](jitter-points.md)
- [Transform Points](move-points.md)
- [Delete by Rule](delete-points.md)
- [Set Attribute](set-point-value.md)
