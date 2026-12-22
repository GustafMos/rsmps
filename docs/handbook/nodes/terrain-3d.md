# Terrain 3D

_Terrain_

Draws a terrain from Mountains, Hills or any black Terrain node as a 3D landscape. A terrain wire is all it needs.

## How to use

1. Wire a terrain into Terrain. You see the whole landscape at once. For a game, wire the terrain through Terrain Placement first, and wire that same node into the Walker.
2. Pick a Look: Natural, Desert, Snowy, Volcanic, or Clay for a plain grey model. Height makes the mountains taller or flatter.
3. Turn, Tilt and Zoom walk around the land. Wire a Camera instead to look from your own viewpoint. For lakes, wire a Water Surface into Water. To paint the land yourself, wire a top-down picture into Colors from above.
4. To stand trees or rocks on the land, wire the 3D Model output of Scatter on Terrain (or any 3D Model) into 3D Models. They are hidden behind hills and lit by the same sun.

## In more detail

Draws a terrain as real 3D land: a solid block of earth seen from above at an angle, with grass in the valleys, rock on steep slopes, snow on the peaks, sun shadows, haze and sky. Wire a terrain in and you see a landscape right away. Wire a Water Surface to flood the low ground, a Camera to look from anywhere, or a Material or a painted map to change how the land looks.

## Settings

- **Look**: How the land is coloured: by height (valleys, hills, peaks) and by steepness (steep = rock). Clay is plain grey, good for judging shapes. A wired Material or Colors picture replaces it. Choices: Natural; Desert; Snowy; Volcanic; Clay. Starts as Natural.
- **Width**: How wide the square of land is, in scene units (a default 3D Object is about 2 wide). Ignored when the terrain comes through a Terrain Placement node: set it there. Starts at 6. Goes from 0.5 to 1000.
- **Height**: How tall the mountains are: the distance from the lowest ground to the highest peak. Up is positive. Starts at 1.5. Goes from 0 to 200.
- **Move X**: Starts at 0. Goes from -500 to 500.
- **Move Y**: Up is positive. At 0 the lowest ground is at -1.5, so a default Water Surface (level -1) floods the low parts. Starts at 0. Goes from -20 to 20.
- **Move Z**: Away from the camera is positive. Starts at 0. Goes from -500 to 500.
- **Turn**: Walk around the land. 0 looks from the front. Used only when no Camera is wired. Starts at 30 degrees. Goes from -180 to 180.
- **Tilt**: How high you look from. 3 is level with the ground, 89 is straight down. Used only when no Camera is wired. Starts at 35 degrees. Goes from 3 to 89.
- **Size in picture**: How big the land is in the picture. 1 fits the whole land; bigger fills more of the picture. Used only when no Camera is wired. Starts at 1. Goes from 0.3 to 6.
- **Left / right**: Slides the land across the picture. Positive moves it right. Starts at 0. Goes from -2 to 2.
- **Up / down**: Slides the land up or down in the picture. Positive moves it up. Starts at 0. Goes from -2 to 2.
- **Spin**: Whole turns around the land per loop. 0 = still. Used only when no Camera is wired. Starts at 0 cycles per loop, or per second (the unit button). Goes from -4 to 4, whole numbers only.
- **Sun direction**: Left to right around you. 0 = sun behind you, 180 = sun in front (the land is backlit). Starts at -50 degrees. Goes from -180 to 180.
- **Sun height**: Low sun = long shadows. Starts at 35 degrees. Goes from 1 to 90.
- **Shadows**: Mountains throw shadows on the land. A switch, on to start with.
- **Haze**: A light mist that fades the far land into the sky. Starts at 0.35. Goes from 0 to 1.
- **Sky behind**: On: draws the sky behind the land. Off: transparent around the land, so you can layer it over other pictures. A switch, on to start with.
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera with "Match the room's light"), use it instead of the light below. No effect with other cameras. A switch, on to start with.
- **Quality**: Draft draws at half size, without soft hollows: fast on a phone. Normal smooths edges. High is the cleanest and slowest. Choices: Draft; Normal; High. Starts as Normal.

## Wires in

- [Terrain](../wires/terrain.md) _(needed)_: A landscape height map.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Material](../wires/material.md) _(optional)_: What the surface of a 3D object looks like (color, shine, texture).
- [Colors from above](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Water](../wires/water.md) _(optional)_: A water surface: its level, waves and tint.
- [3D Models](../wires/model.md) _(optional)_: A real 3D model made of meshes. Takes several wires.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Depth](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Terrain Placement](terrain-place.md)
- [Scatter on Terrain](scatter-terrain.md)
- [Water Surface](water-surface.md)
- [3D Camera](camera.md)
- [3D Object](object-3d.md)
- [Material](material.md)

## See it working

These templates use it. Open one and press play.

- **Mountain landscape with lakes** (template): A turning mountain range with snowy peaks and lakes in the valleys, all made from black Terrain nodes. Change the Seed on Mountains for another range.
- **Mountain from a model** (template): A rock is pressed into rolling hills like a stamp, then rain weathers it into a mountain. Swap the Rock for any 3D shape, or move and size it on Terrain Stamp.
- **Ice-age mountains by the sea** (template): Mountains carved by glaciers, with snow on the heights, a sandy coast and a sea. Change the Seed on Mountains for another land, or move Sea level and Snow line.
