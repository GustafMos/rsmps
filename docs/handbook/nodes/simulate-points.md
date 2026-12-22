# Simulate Points

_Points_

Makes points that are born, fly, fall, swirl and fade away. With nothing wired it is a fountain on the floor, so you see motion at once.

## How to use

1. Add it and wire its Points output into Draw Points. A fountain sprays up from the floor.
2. Change how it looks: Born (Per second or All at the start), Lifespan, Start speed, Max points. Gravity, Wind, Swirl, Vortex and Attract push the points around; Floor lets them bounce.
3. To spray from a shape, wire points (a 3D model works too) into Born from: new points are born on them and leave along their surface direction. If they move or come from a camera, points already flying carry on and new ones are born where the source is now. To land on a picture, wire it into Bump into picture: a moving shape, video or camera is followed as it changes. To let points flow through a picture and gather on its bright parts, wire it into Slow down on picture (a changing one is followed too).
4. To pull the points into a shape, wire points into Pull into shape and raise Pull into shape (0 = free, 1 = settled in it). A moving shape is followed. Key it 0, 1, 0 to form the shape and fall apart again. Cache simulation is not used while a shape is wired.

## In more detail

Particles that move on their own: a fountain, sparks, dust, a swarm. Add it and a fountain sprays up from the floor. Wire points into it to make them the place where new points are born. Draw Points after it shows them. Calculated on the graphics card, so hundreds of thousands of points keep moving.

## Settings

- **Born**: Per second: new points keep being born, like a fountain. All at the start: every point is born in the first moment, like a burst. Choices: Per second; All at the start. Starts as Per second.
- **Points per second**: How many points are born every second. Points alive = this x Lifespan (up to Max points). Starts at 20000. At least 1.
- **How many**: How many points are born at the start (never more than Max points). Starts at 100000. At least 1.
- **Lifespan**: How long a point lives, in seconds, before it disappears. Starts at 2.5 seconds. Goes from 0.05 to 120.
- **Lifespan spread** _(advanced)_: How much lifespans differ. 0 = all the same, 1 = from nearly nothing to double. Starts at 0.3. Goes from 0 to 1.
- **Start speed**: How fast a point leaves where it is born, along the direction of the surface it is born on (up for the fountain). Negative goes inward. Starts at 4.5. Goes from -50 to 50.
- **Random speed**: Extra speed in a random direction, so points spread out. 0 = every point leaves the same way. Starts at 0.4. Goes from 0 to 50.
- **Max points**: The most points alive at once. More points are smoother but heavier. When more are born than fit, the oldest are replaced. Starts at 200000. At least 1000.
- **Keep source colors**: On: points born on wired points take their color and size. Off, or with nothing wired: they use the color and size below. A switch, on to start with.
- **Color**: The color of new points (when they do not take it from the points they are born on). A color, starting at #8cccff.
- **Dot size**: How big each point is, in scene units. Draw Points can scale it. Starts at 0.02. Goes from 0.001 to 2.
- **Fade out at end**: Points fade away softly during the last third of their life instead of vanishing. A switch, on to start with.
- **Gravity**: How hard points are pulled down. 0 = they float. Negative = they rise like smoke. Starts at 9.8. Goes from -50 to 50.
- **Swirl**: Soft swirling pushes that make the points curl and billow like smoke. 0 = none. Starts at 0.4. Goes from 0 to 30.
- **Swirl size**: How wide each swirl is, in scene units. Starts at 1.5. Goes from 0.05 to 20.
- **Swirl changes**: How fast the swirls change over time. 0 = frozen swirls. Starts at 0.5. Goes from 0 to 10.
- **Wind**: How hard the wind blows. 0 = still air. Starts at 0. Goes from 0 to 50.
- **Wind goes right**: Wind direction: right (+) or left (-). Starts at 1. Goes from -1 to 1.
- **Wind goes up**: Wind direction: up (+) or down (-). Starts at 0. Goes from -1 to 1.
- **Wind goes away**: Wind direction: away from the front (+) or toward it (-). Starts at 0. Goes from -1 to 1.
- **Drag** _(advanced)_: Air that slows points down. 0 = no slowing, higher = thick air. Starts at 0.1. Goes from 0 to 20.
- **Vortex**: Spins points around an upright line, like a tornado. Negative spins the other way. 0 = none. Starts at 0. Goes from -50 to 50.
- **Vortex left-right**: Where the upright line stands: left or right. Starts at 0. Goes from -20 to 20.
- **Vortex near-far**: Where the upright line stands: toward or away from you. Starts at 0. Goes from -20 to 20.
- **Attract**: Pulls points toward a spot (negative pushes them away). 0 = none. Starts at 0. Goes from -50 to 50.
- **Attract left-right**: Where the spot is: left or right. Starts at 0. Goes from -20 to 20.
- **Attract height**: Where the spot is: up or down. Starts at 1. Goes from -20 to 20.
- **Attract near-far**: Where the spot is: toward or away from you. Starts at 0. Goes from -20 to 20.
- **Grip**: How much points hold on to the picture's edges. 0 = they slide straight off, 1 = they stick where they land. Starts at 0.6. Goes from 0 to 1.
- **Rest distance**: How far from the edge points come to rest (scene units). A bigger number makes a thicker layer of points gather along an edge. Starts at 0.03. Goes from 0 to 1.
- **Leave at the edge**: On: a point that falls below the picture, or out of its sides, disappears, so points leave at the bottom. Off: they keep falling. (Also applies to Slow down on picture: with it wired, points leave the picture at the bottom and sides.) A switch, on to start with.
- **Hold on bright**: How much the bright parts of the picture hold points back. 0 = points fly through unchanged, 1 = they nearly stop on the brightest parts and on bright outlines, so they gather there. Starts at 0.85. Goes from 0 to 1.
- **Pull into shape**: How strongly the points are drawn into the wired shape. 0 = no pull (gravity and the rest act as usual), 1 = they settle firmly into the shape. Animate it to turn a shape into points and back. Starts at 0.5. Goes from 0 to 1.
- **Snap** _(advanced)_: How quick and stiff the pull is. Low = lazy, high = snaps into the shape fast. Starts at 0.5. Goes from 0 to 1.
- **Floor**: A floor that points cannot fall through. 1 unit below the middle, where a default 3D Object stands. A switch, on to start with.
- **Floor height**: How high the floor is. Starts at -1. Goes from -20 to 20.
- **Bounce**: How much points bounce back up. 0 = they stick, 1 = they keep all their speed. Starts at 0.4. Goes from 0 to 1.
- **Friction**: How much points slow down sideways when they touch the floor. 0 = slide, 1 = stop dead. Starts at 0.3. Goes from 0 to 1.
- **Simulation**: Live calculates the points as you play. Use cache plays back a stored calculation (pressing Cache simulation in the panel switches to it for you): smooth even for millions of points, and the camera can still move. If anything changed since, it shows live again until you cache again. Choices: Live; Use cache. Starts as Live.
- **Flowing at start** _(advanced)_: On: the fountain has been running for one lifespan when the project starts, so the first picture is already full. Off: it starts empty. A switch, on to start with.
- **Fountain width** _(advanced)_: How wide the built-in fountain is. Only used when nothing is wired into Born from. Starts at 0.25. Goes from 0 to 5.
- **Loop seam** _(advanced)_: What happens when Loop brings you back to the start. Blend: a flowing fountain carries on with no jump; a burst, a shape or a moving input dissolves into how it looks at the start. Start over: the points jump back to the start. No effect with Loop off or a live source. Choices: Blend; Start over. Starts as Blend.
- **Substeps** _(advanced)_: Calculation steps per frame. More is more exact for fast points and floor bounces but slower. Starts at 1. Goes from 1 to 8, whole numbers only.
- **Seed** _(advanced)_: A different number gives a different random fountain. Starts at 1. Goes from 0 to 9999, whole numbers only.

## Wires in

- [Born from](../wires/points.md) _(optional)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Bump into picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Pull into shape](../wires/points.md) _(optional)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Slow down on picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Connect next

- [Draw Points](draw-points.md)
- [Set Attribute](set-point-value.md)
- [Noise Move](noise-move-points.md)
- [To Points](to-points.md)
