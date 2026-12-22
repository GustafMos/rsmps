# Splat Map

_Terrain_

Decides which ground layer goes where: grass on flat ground, rock on steep slopes, snow high up, sand or wet ground low down. The saved picture has one layer in each of red, green, blue and alpha.

## How to use

1. Wire a terrain into Terrain. The viewer shows the four layers in clear colours: green = grass, grey = rock, white = snow, sand = sand or wet.
2. Move Snow line up or down, and make Rock on slopes smaller to get more rock.
3. To decide a layer yourself, wire a mask into Grass, Rock, Snow or Wet (it replaces that rule). For wet ground, the Flow mask of Erosion works well.
4. To save it for a game engine, wire Splat into Export Terrain (its Splat map input) and press Save files there.

## Needs to be wired

- **Terrain** _(needed)_: The land to paint.

## In more detail

Makes the picture a game engine uses to paint the ground: red = grass, green = rock, blue = snow, alpha = sand or wet ground. The four always add up to one. Works with just a terrain wired in; wire masks to decide a layer yourself.

## Settings

- **Snow line**: How high the snow starts. Lower it for snow further down the mountain. Starts at 0.7. Goes from 0 to 1.2.
- **Rock on slopes**: From how steep the ground turns to rock. Smaller = more rock. 0 degrees is flat, 90 is a sheer wall. Starts at 35 degrees. Goes from 5 to 85.
- **Sand height** _(advanced)_: How high the sand and wet ground reach above the lowest land. Not used when a Wet mask is wired. Starts at 0.12. Goes from 0 to 0.6.
- **Softness** _(advanced)_: How gently one layer fades into the next. 0 = hard edges. Starts at 0.5. Goes from 0 to 1.

## Wires in

- [Terrain](../wires/terrain.md) _(needed)_: A landscape height map.
- [Grass](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Rock](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Snow](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Wet](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Splat](../wires/image.md): A picture (one frame of a picture or video).
- [Preview](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Export Terrain](terrain-export.md)
- [Terrain Colors](land-colors.md)
- [Erosion](terrain-erosion.md)
- [Slope Mask](terrain-slope-mask.md)
