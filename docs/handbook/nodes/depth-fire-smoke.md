# Depth Fire & Smoke

_Fire, Smoke & Water_

What the camera sees smokes heavily and can burn, lit by one cone of light on a floor. It works as soon as you add it.

## How to use

1. Add it: a smoking head, burning a little at the edges. Turn walks round it; Fire at 1 sets it all alight, 0 puts it out.
2. Wire Live Depth (or a depth camera) into Depth and move Farthest up until only you are left.
3. Rise under 0 makes the smoke heavy, over 0 lets it float up. Move a hand to throw it.
4. Light direction 180 lights you from behind. Or wire Light nodes into Lights for lamps of your own.

## In more detail

Heavy smoke and fire on whatever a depth picture sees, as a real gas in 3D: it slides off a face, spreads over a floor, gets thrown by a moving hand and can be set on fire, lit by a hard cone of light. Add it and a smoking bust shows at once, already burning a little. Wire Depth from Live Depth or a depth camera (white = near) to use your own picture and move Farthest until only you are left.

## Settings

- **Nearest**: The nearest depth that counts (1 = right at the camera, white in the depth picture). Starts at 1. Goes from 0 to 1.
- **Farthest**: The farthest depth that counts. Move it up until only you are left. Starts at 0.35. Goes from 0 to 1.
- **Amount**: How thick the smoke is. Starts at 1. Goes from 0.05 to 4.
- **Fire**: 0 is smoke only. A little burns at the edges, 1 is all alight. Starts at 0.35. Goes from 0 to 1.
- **Rise**: Under 0 the smoke is heavy and slides down, over 0 it floats up. Flames always rise. Starts at -0.4. Goes from -1 to 1.
- **Turn**: Walk the camera round it. 0 is the view of the picture. Starts at 0 degrees. Goes from -180 to 180.
- **Wind**: How hard the wind carries the smoke. 0 is still air. Starts at 0. Goes from 0 to 2.
- **Wind direction**: 0 blows to the right, 90 away from the camera, 180 to the left, -90 toward the camera. Starts at 0 degrees. Goes from -180 to 180.
- **Light direction**: Where the light comes from: 0 from the camera, -90 from the left, 90 from the right, 180 from behind. Starts at -60 degrees. Goes from -180 to 180.
- **Light height**: Above 0 lights from above, below 0 from underneath. Starts at 35 degrees. Goes from -90 to 90.
- **Light cone**: How wide the light is. Starts at 24 degrees. Goes from 5 to 80.
- **Fire from** _(advanced)_: Where it catches first. The Burn here mask narrows it further. Choices: Edges; All over; What moves. Starts as Edges.
- **Flame color** _(advanced)_: Choices: Natural; Blue; Green; Purple. Starts as Natural.
- **Detail** _(advanced)_: Makes small features like a nose and lips stand out more. Starts at 1.4. Goes from 0 to 4.
- **Keep shape** _(advanced)_: How clearly the body stays readable inside its smoke. 0 is smoke only. Starts at 0.7. Goes from 0 to 1.
- **Drag** _(advanced)_: How hard a moving body throws the smoke. Starts at 1.5. Goes from 0 to 4.
- **Swirl** _(advanced)_: How much it curls and rolls. 0 is smooth. Starts at 1. Goes from 0 to 3.
- **Life** _(advanced)_: How long smoke lasts. Starts at 4 seconds. Goes from 0.2 to 10.
- **Slow motion** _(advanced)_: How fast it all runs. 1 is natural, lower is slow motion. Starts at 1. Goes from 0.05 to 1.
- **Steady** _(advanced)_: Calms a flickering depth picture. Starts at 0.7. Goes from 0 to 0.95.
- **Light color** _(advanced)_: A color, starting at #fff5e6.
- **Ambient light** _(advanced)_: Light from everywhere. Lower gives deeper shadows. Starts at 0.06. Goes from 0 to 1.
- **Shadows** _(advanced)_: How much the smoke shades itself and the floor. Starts at 1. Goes from 0 to 3.
- **Beam** _(advanced)_: How much the light shows in the air (Studio background). Starts at 0.8. Goes from 0 to 2.
- **Tilt** _(advanced)_: Look from above (over 0) or below. Starts at 9 degrees. Goes from -80 to 80.
- **Zoom** _(advanced)_: Starts at 0.82. Goes from 0.3 to 3.
- **Smoke color** _(advanced)_: A color, starting at #e6e8ed.
- **Color from** _(advanced)_: From picture colors the body with the Picture. Choices: Smoke color; From picture. Starts as Smoke color.
- **Background** _(advanced)_: Choices: Studio; Black; See-through. Starts as Studio.
- **Relief** _(advanced)_: How deep the depth picture is in 3D. Starts at 0.6. Goes from 0 to 2.
- **Thickness** _(advanced)_: How deep the body is behind what the camera sees. Starts at 0.3. Goes from 0 to 1.
- **Quality** _(advanced)_: Automatic picks Phone on a phone and Normal on a computer. High needs a strong graphics card. Choices: Automatic; Phone; Normal; High. Starts as Automatic.
- **Seed** _(advanced)_: Another number gives another arrangement. Starts at 1. Goes from 0 to 9999, whole numbers only.

## Wires in

- [Depth](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Only here](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Burn here](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Lights](../wires/model.md) _(optional)_: A real 3D model made of meshes. Takes several wires.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Live Depth](depth-live.md)
- [Person Mask](person-mask.md)
- [Light](light-3d.md)
- [Depth Smoke](smoke-from-depth.md)
- [Smoke & Fire 3D](smoke-fire-3d.md)

## See it working

These templates use it. Open one and press play.

- **Burning portrait** (template): You, on fire, live: heavy smoke slides off you and flames lick at your outline. Move Farthest until only you are left. Allow the camera and press play.
