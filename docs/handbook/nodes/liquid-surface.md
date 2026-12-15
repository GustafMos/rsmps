# Liquid Surface

_Points_

Turns liquid points into a smooth glossy liquid surface, so water looks like water and not like a cloud of dots.

## How to use

1. In Simulate Materials tick Split off liquid (under Show more), then wire its Liquid only output into Points here.
2. Pick a Look: Water, Honey, Slime, Lava or Milk. Choose Custom for your own Color.
3. Raise Smoothness for one calm body of liquid, lower it for more splashy droplets.
4. Optional: wire the same Camera you gave Draw Points, and layer the two with Merge so sand and water share one view.

## Needs to be wired

- **Points** _(needed)_: Wire in points, e.g. the Liquid only output of Simulate Materials.

## In more detail

Draws points as one smooth, shiny liquid surface (water, honey, slime, lava or milk) instead of separate dots. Wire in the Liquid only output of Simulate Materials and the liquid looks like liquid. Wire a Camera to look from another side.

## Settings

- **Look**: What the liquid is made of. Water is clear and glossy, Honey and Slime are thick, Lava glows, Milk is white and creamy. Custom lets you choose the color. Choices: Water; Honey; Slime; Lava; Milk; Custom. Starts as Water.
- **Color**: The color of the liquid. A color, starting at #4db3eb.
- **Smoothness**: How much the droplets melt into one body. 0 is bumpy and splashy, 1 is glassy smooth. Starts at 0.7. Goes from 0 to 1.
- **Glossiness** _(advanced)_: How shiny it is: the sky reflection and the little sun glints. Starts at 0.8. Goes from 0 to 1.
- **Clarity** _(advanced)_: 1 is clear like water, 0 is solid color like paint. Starts at 0.5. Goes from 0 to 1.
- **Droplet size** _(advanced)_: How big each droplet is drawn. 1 fits the gap between points. Bigger makes a thicker, more solid liquid. Starts at 1. Goes from 0.3 to 3.
- **Light azimuth** _(advanced)_: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera), use it instead of the light above. A switch, on to start with.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.

## Wires in

- [Points](../wires/points.md) _(needed)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Picture](../wires/image.md): A picture (one frame of a picture or video).
- [Depth](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Simulate Materials](simulate-materials.md)
- [Liquid 3D](liquid-3d.md)
- [Draw Points](draw-points.md)
- [3D Camera](camera.md)

## See it working

These templates use it. Open one and press play.

- **Sand and water** (template): A cube of sand and a ball of water fall onto each other. Change what each is made of on Set Material.
