# Terrain Colors

_Terrain_

Colours a terrain by simple rules: low ground is sand, flat ground is grass, steep slopes are rock, high ground is snow. The result is a top-down picture the size of the terrain.

## How to use

1. Wire a terrain (from Mountains, Hills...) into Terrain. The viewer shows the coloured land from above.
2. Pick a Look: Alpine, Green hills, Desert, Autumn, Snowy winter or Volcanic. Use Snow line, Rock on slopes and Sand at the bottom to move where each layer starts. Edge noise makes the borders ragged and natural.
3. To colour the 3D land, wire Picture into Terrain 3D’s Colors from above (or Terrain to Mesh’s Colors). Rivers: wire a River mask into River mask and the water colour is painted along it.
4. More choices are in Advanced: your own colours or photos for each layer, Shade for a lit map look, Bands for pixel-art colours.

## Needs to be wired

- **Terrain** _(needed)_: The land to colour.

## In more detail

Paints a colour picture of the land seen from above: sand on the beaches, grass on flat ground, forest in the middle, rock on steep slopes and snow on the peaks. Wire it into Terrain 3D (Colors from above) to colour the 3D land, or use the picture alone as a map.

## Settings

- **Look**: Sets the colours and where each layer goes. The settings below fine-tune it. Choices: Alpine; Green hills; Desert; Autumn; Snowy winter; Volcanic. Starts as Alpine.
- **Snow line**: 0 = where the Look puts it. Up: snow only on the highest peaks. Down: snow comes lower into the valleys. Starts at 0. Goes from -0.5 to 0.5.
- **Rock on slopes**: 0 = no bare rock. 1 = as the Look says. 2 = rock on even gentle slopes. Starts at 1. Goes from 0 to 2.
- **Sand at the bottom**: 0 = no sand. 1 = as the Look says. 2 = sand climbs higher up the land. Starts at 1. Goes from 0 to 2.
- **Edge noise**: 0 = clean, smooth borders between the layers. 1 = ragged, natural borders and a little speckle. Starts at 0.5. Goes from 0 to 1.
- **Sand color** _(advanced)_: The colour of the sand, painted on the low ground, the beaches. Wire a picture (a photo of grass, rock...) to use it as a repeating texture instead. Each Look picks its own colours until you set one. A color, starting at #c2b080.
- **Grass color** _(advanced)_: The colour of the grass, painted on the flat ground. Wire a picture (a photo of grass, rock...) to use it as a repeating texture instead. Each Look picks its own colours until you set one. A color, starting at #548033.
- **Forest floor color** _(advanced)_: The colour of the forest floor, painted on the middle heights, as patches. Wire a picture (a photo of grass, rock...) to use it as a repeating texture instead. Each Look picks its own colours until you set one. A color, starting at #244d21.
- **Rock color** _(advanced)_: The colour of the rock, painted on the steep slopes. Wire a picture (a photo of grass, rock...) to use it as a repeating texture instead. Each Look picks its own colours until you set one. A color, starting at #736961.
- **Snow color** _(advanced)_: The colour of the snow, painted on the high ground, but not on the steepest slopes. Wire a picture (a photo of grass, rock...) to use it as a repeating texture instead. Each Look picks its own colours until you set one. A color, starting at #f2f7ff.
- **Water color** _(advanced)_: The colour of the water, painted where the River mask is white. Wire a picture (a photo of grass, rock...) to use it as a repeating texture instead. Each Look picks its own colours until you set one. A color, starting at #336b99.
- **Forest floor** _(advanced)_: 0 = no forest floor, 1 = as the Look says, 2 = more of it. Starts at 1. Goes from 0 to 2.
- **Steep rock**: Rock colour in bands on every steep wall, also thin ones such as cliff layers, over grass and snow. 0 = off. Starts at 0. Goes from 0 to 1.
- **Snow clings up to** _(advanced)_: The steepest slope that still holds snow. Steeper rock faces stay bare. Starts at 56 degrees. Goes from 10 to 90.
- **Tile size** _(advanced)_: How big one repeat of a wired texture picture is, as a part of the land (0.125 = it repeats 8 times across). Starts at 0.125. Goes from 0.02 to 1.
- **Seed** _(advanced)_: Another number moves the ragged edges and forest patches. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Shade** _(advanced)_: Bakes sun and shadow into the picture (sun from the upper left) for a flat map look, handy for 2D game maps. Leave it off when the picture goes onto Terrain 3D, which lights the land itself. A switch, off to start with.
- **Bands** _(advanced)_: 0 = smooth colours. 2 to 16 = only that many shades per colour channel, for a pixel-art map. Starts at 0. Goes from 0 to 16, whole numbers only.

## Wires in

- [Terrain](../wires/terrain.md) _(needed)_: A landscape height map.
- [River mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Picture](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Terrain 3D](terrain-3d.md)
- [Slope Mask](terrain-slope-mask.md)
- [Height Mask](terrain-height-mask.md)
- [Mountains](terrain-mountains.md)
