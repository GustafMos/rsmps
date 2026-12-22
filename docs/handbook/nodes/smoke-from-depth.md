# Depth Smoke

_Fire, Smoke & Water_

Whatever is in front of the camera turns to smoke that rises and drifts, lit so its shape shows. It smokes as soon as you add it.

## How to use

1. Add it: a smoking head rises. Press Orbit view on the picture and drag to walk around the smoke; Turn does the same with a slider.
2. Right-click your camera or video and pick "Turn into smoke". Or wire Live Depth into Depth.
3. Move Farthest up until only you are left. Wire Person Mask into Only here to be exact. Detail makes nose and lips stand out more.
4. Set Wind and Light direction (180 lights from behind). Or press Add a light and drag a real lamp on the picture: behind you it rims you.

## In more detail

Turns what a depth map sees into 3D smoke, live. A person looks as if made of smoke, with their face and expressions lit by your light, and you can turn the camera around them. Add it and a smoking bust shows at once. Wire Depth from Live Depth or AI Depth to smoke your own picture, move Farthest until only you are left, and set the wind and the light. Wire Light nodes into Lights to light the smoke with lamps you drag on the picture.

## Settings

- **Nearest**: The nearest depth that smokes (1 = right at the camera, white in the depth map). Starts at 1. Goes from 0 to 1.
- **Farthest**: The farthest depth that smokes. Move it up until only you are left. Starts at 0.35. Goes from 0 to 1.
- **Amount**: How thick the smoke is. Starts at 1. Goes from 0.05 to 4.
- **Detail**: Makes small features like a nose and lips stand out more. 0 leaves the depth as it is. Starts at 2. Goes from 0 to 4.
- **Turn**: Walk the camera around the smoke. 0 is the view of the picture. Starts at 0 degrees. Goes from -180 to 180.
- **Wind**: How hard the wind carries the smoke. 0 is still air. Starts at 0. Goes from 0 to 2.
- **Wind direction**: 0 blows to the right, 90 away from the camera, 180 to the left, -90 toward the camera. Starts at 0 degrees. Goes from -180 to 180.
- **Light direction**: Where the light comes from: 0 from the camera, -90 from the left, 90 from the right, 180 from behind (the smoke glows). Starts at -55 degrees. Goes from -180 to 180.
- **Light height**: Above 0 lights from above, below 0 from underneath. Starts at 30 degrees. Goes from -90 to 90.
- **Light color**: A color, starting at #fff2e0.
- **Ambient light**: Light from everywhere. Lower gives deeper shadows. Starts at 0.16. Goes from 0 to 1.
- **Glow through** _(advanced)_: How much light comes through the smoke when the light is behind it. Starts at 0.7. Goes from 0 to 1.
- **Shadows** _(advanced)_: How much the smoke shades itself. 0 lets the light go everywhere. Starts at 1. Goes from 0 to 3.
- **Tilt** _(advanced)_: Look from above (over 0) or below. Starts at 0 degrees. Goes from -80 to 80.
- **Zoom** _(advanced)_: Starts at 1. Goes from 0.3 to 3.
- **Use a camera**: Only in older projects. A wired 3D Camera is used without it. A switch, off to start with.
- **Relief** _(advanced)_: How deep the depth map is in 3D. Starts at 0.6. Goes from 0 to 2.
- **Thickness** _(advanced)_: How deep the smoke is behind the surface. 0.3 is about as deep as a head. Starts at 0.3. Goes from 0 to 1.
- **Back** _(advanced)_: A depth map only sees the front. Rounded makes up a smooth back; Open leaves a thin shell. Choices: Rounded; Open. Starts as Rounded.
- **Rise** _(advanced)_: How fast the smoke goes up. Starts at 1. Goes from 0 to 3.
- **Swirl** _(advanced)_: How much it curls as it drifts away. 0 is smooth. Starts at 1. Goes from 0 to 3.
- **Life** _(advanced)_: How long smoke lasts. Short keeps the face sharp, long leaves trails. Starts at 1.2 seconds. Goes from 0.2 to 4.
- **Slow motion** _(advanced)_: How fast the smoke runs. 1 is natural, lower is slow motion. Starts at 1. Goes from 0.05 to 1.
- **Seed** _(advanced)_: Another number gives another arrangement. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Quality** _(advanced)_: Automatic picks Phone on a phone and Normal on a computer. Particles: Phone 100 thousand, Normal 400 thousand, High 1 million. Phone also draws at a lower resolution. Choices: Automatic; Phone; Normal; High. Starts as Automatic.
- **Smoke color** _(advanced)_: A color, starting at #dbe0eb.
- **Color from** _(advanced)_: From picture gives each bit of smoke the color of the Picture where it started. Choices: Smoke color; From picture. Starts as Smoke color.
- **Background** _(advanced)_: Choices: Black; See-through. Starts as Black.

## Wires in

- [Depth](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Only here](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Lights](../wires/model.md) _(optional)_: A real 3D model made of meshes. Takes several wires.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Live Depth](depth-live.md)
- [Person Mask](person-mask.md)
- [Light](light-3d.md)
- [Smoke & Fire 3D](smoke-fire-3d.md)
- [Rain](rain-on-depth.md)

## See it working

These templates use it. Open one and press play.

- **Smoke portrait** (template): You, made of smoke in 3D, live: drag Turn to look around yourself and set the light and the wind. Move Farthest until only you are left. Allow the camera and press play.
