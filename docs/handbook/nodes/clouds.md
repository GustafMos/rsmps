# Clouds

_Environment_

Draws a sky full of clouds, as a picture. The clouds drift in the wind and slowly change shape.

## How to use

1. Add Clouds: a blue sky with puffy clouds shows straight away. There is nothing to wire. Pick a Look (Puffy, Wispy streaks, Overcast, Storm, Sunset): it sets the colours and how thick the clouds are.
2. Cover = how much of the sky is cloud. Softness = hard-edged or fluffy. Change the Seed for a different sky.
3. Wind moves the clouds (0 = a still picture) and Wind direction sets which way. With Loop on the drift repeats cleanly.
4. Background: Sky gradient, See-through or Plain colour. Behind a 3D Scene: wire the Camera into Camera to see the sky that camera sees, and wire Sky picture 360 into a Sky (Your own picture) so it lights the scene too. For more sky, lower the Camera's Height angle to 0 or below.

## In more detail

A sky with clouds, made for you: puffy, wispy, overcast, stormy or sunset. It looks right the moment you add it. The clouds drift and slowly change shape, and loop cleanly. Use it as a backdrop, or take the Mask for cloud shadows.

## Settings

- **Look**: The sort of sky. It sets the colours and how thick and soft the clouds are; the other settings fine-tune it. Choices: Puffy; Wispy streaks; Overcast; Storm; Sunset. Starts as Puffy.
- **Cover**: How much of the sky is cloud. The middle (0.5) is the look's own amount; 0 = clear sky, 1 = solid cloud. Starts at 0.5. Goes from 0 to 1.
- **Softness**: Low = clouds with crisp edges. High = fluffy, faded edges. The middle is the look's own. Starts at 0.5. Goes from 0 to 1.
- **Wind**: 0 = a still picture. Higher = the clouds drift faster and change shape. With Loop on it repeats exactly every loop (at least one full drift). Starts at 2. Goes from 0 to 10.
- **Wind direction**: 0 = clouds drift to the left. 90 = down, -90 = up, 180 = right. Starts at 0 degrees. Goes from -180 to 180.
- **Seed**: Another number gives another sky. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Background**: Choices: Sky gradient; See-through; Plain colour. Starts as Sky gradient.
- **Use my own colors** _(advanced)_: Off: the Look picks the colours. On: use the colours below. A switch, off to start with.
- **Cloud color** _(advanced)_: A color, starting at #ffffff.
- **Shadow color** _(advanced)_: The dark underside of the clouds. A color, starting at #99b0d6.
- **Sky top color** _(advanced)_: A color, starting at #3373db.
- **Sky low color** _(advanced)_: The sky near the bottom of the picture. A color, starting at #a3d1f7.
- **Plain color** _(advanced)_: A color, starting at #3373db.
- **Cloud size** _(advanced)_: 1 = the look's own. Higher = bigger clouds, fewer of them on screen. Starts at 1. Goes from 0.25 to 4.
- **Bands** _(advanced)_: 0 = smooth shading. 3 or 4 = the light on the clouds (and the sky) is cut into that many flat steps, for pixel art. Starts at 0. Goes from 0 to 8, whole numbers only.
- **Sun direction** _(advanced)_: With a Camera wired, and in the 360 picture: where the sun stands, like Light azimuth of a 3D Scene. Starts at -35 degrees. Goes from -180 to 180.
- **Sun height** _(advanced)_: With a Camera wired, and in the 360 picture: low = the sun near the horizon. Starts at 30 degrees. Goes from -10 to 90.
- **Turn** _(advanced)_: With a Camera wired, and in the 360 picture: turns the clouds around you. Starts at 0 degrees. Goes from -180 to 180.
- **Brightness** _(advanced)_: With a Camera wired, and in the 360 picture. Starts at 1. Goes from 0 to 3.
- **Perspective** _(advanced)_: 0 = looking straight at a flat layer of clouds. 1 = looking up at a sky: the clouds get smaller and fade toward the horizon at the bottom. Starts at 0. Goes from 0 to 1.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Cloud mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).
- [Sky picture 360](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Noise](noise.md)
- [Rock](rock.md)
