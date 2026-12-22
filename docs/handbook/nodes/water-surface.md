# Water Surface

_Fire, Smoke & Water_

A moving water surface in your 3D scene: an endless ocean or a finite pool, with waves that loop exactly. It shows an ocean as soon as you add it, with nothing wired.

## How to use

1. Add it. You already see an animated ocean under a sky.
2. Pick a Look: Ocean, Calm lake, Stormy sea, Swimming pool, Tropical lagoon or Custom. Wave height and Wave speed change the waves; the wind is in Advanced settings.
3. Inside a 3D Scene: wire 3D Model into the scene, so it mirrors the Sky and the models; wire Water into a Group 3D to make a boat ride it.
4. To drop things in: select a 3D Object and press Put in water in its Water section (or tick it under Things in the water here). It falls, splashes, sinks a little and floats, rocking with the waves. This wires Physics and a Stack for you.

## In more detail

An ocean, lake or swimming pool with moving waves, foam, sky reflections and sun glints, placed in the 3D scene (y = -1 is where a default 3D Object sits). Add it and you see an animated ocean to the horizon. Pick a look in Look, or choose Custom to set the colors yourself. To drop 3D objects into it, tick them under Things in the water: they splash in and float. Its 3D Model output is the same waves as a real surface inside a 3D Scene.

## Settings

- **Look**: The whole look of the water in one pick. Choose Custom to set the colors and wave shape yourself (it starts from Ocean). Choices: Ocean; Calm lake; Stormy sea; Swimming pool; Tropical lagoon; Custom. Starts as Ocean.
- **Water level**: Height of the calm water (up is positive). -1 is where a default 3D Object stands. Starts at -1. Goes from -20 to 20.
- **Endless** _(advanced)_: On: water all the way to the horizon. Off: a square pool. A switch, on to start with.
- **Pool half-size** _(advanced)_: Half the width of the square pool, in scene units (a default 3D Object is about 2 wide). Starts at 6. Goes from 0.1 to 200.
- **Move X** _(advanced)_: Starts at 0. Goes from -50 to 50.
- **Move Z** _(advanced)_: Away from the camera is positive. Starts at 0. Goes from -50 to 50.
- **Water depth** _(advanced)_: How far down the bottom is. You see it when you wire a picture into “Seen through the water”, in a pool, and in the lagoon look. Starts at 2. Goes from 0.1 to 30.
- **Wave height**: How tall the waves are compared with the chosen look (1 = as the look is). 0 is flat water. Starts at 1. Goes from 0 to 4.
- **Ripples**: Fine ripples on top of the waves, for the 3D Model in a 3D Scene: they break up what the water mirrors and fade with distance. 0 = smooth between the waves. Things floating ride the waves only. Starts at 0.35. Goes from 0 to 1.
- **Wind direction** _(advanced)_: Which way the waves travel. 0 = rolling toward the camera, 90 = toward the right. Starts at 20 degrees. Goes from -180 to 180.
- **Wave speed**: How many big waves pass by (smaller waves go faster). Counted per loop it is a whole number, so it loops exactly. 0 = frozen. Starts at 1 cycles per loop, or per second (the unit button). Goes from 0 to 8, whole numbers only.
- **Wave size**: Distance from one big wave to the next, in scene units. Starts at 7. Goes from 0.02 to 40.
- **Choppiness**: 0 = soft rolling waves, 1 = sharp, pointed crests. Starts at 0.55. Goes from 0 to 1.
- **Deep color**: The color of the water where you cannot see the bottom. A color, starting at #05294d.
- **Shallow color**: The color of thin or well-lit water, such as wave tops. A color, starting at #1a808f.
- **Clarity** _(advanced)_: How far you can see into the water. 0 = murky, 1 = crystal clear. Starts at 0.45. Goes from 0 to 1.
- **Foam** _(advanced)_: White foam on the wave crests. Starts at 0.75. Goes from 0 to 1.
- **Reflection** _(advanced)_: How much the sky shows in the water. It is always strongest at a low viewing angle. Starts at 1. Goes from 0 to 2.
- **Sun glint** _(advanced)_: Sparkle where the sun reflects in the waves. Starts at 1. Goes from 0 to 2.
- **Sky behind**: On: draws the sky above the horizon (and pale paving around a finite pool). Off: transparent around the water, so you can layer it over other pictures. A switch, on to start with.
- **Sky top** _(advanced)_: Also what the water reflects when no sky picture is wired. A color, starting at #336bd9.
- **Sky horizon** _(advanced)_: A color, starting at #b8d6f2.
- **Sun direction**: Left to right around you. 180 is straight ahead, so the sun glitters on the water in front of you. Starts at 165 degrees. Goes from -180 to 180.
- **Sun height**: Low sun = a long sparkling path on the water. Starts at 18 degrees. Goes from -10 to 90.
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera with "Match the room's light"), use it instead of the light below. No effect with other cameras. A switch, on to start with.
- **Sea size** _(advanced)_: For the 3D Model output: how wide the sea is, in scene units. Its triangles are smallest where the wired camera looks. A pool uses Pool half-size instead. Starts at 60. Goes from 2 to 1000.

## Wires in

- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Sky picture (360°)](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Seen through the water](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Water](../wires/water.md): A water surface: its level, waves and tint.
- [Depth](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Connect next

- [3D Object](object-3d.md)
- [Physics](physics.md)
- [3D Camera](camera.md)

## See it working

These templates use it. Open one and press play.

- **Floating objects** (template): A lake with a ball that floats and a box that sinks. Both fall in with a splash. Press play. To add your own, select a 3D Object and press Put in water.
- **Mountain landscape with lakes** (template): A turning mountain range with snowy peaks and lakes in the valleys, all made from black Terrain nodes. Change the Seed on Mountains for another range.
