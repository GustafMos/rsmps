# Rain

_Fire, Smoke & Water_

Rain over your picture or live camera that hits what is there: it splashes, slides off and hides behind people. It rains as soon as you add it, with nothing wired.

## How to use

1. Add it. Rain already falls and splashes on a floor.
2. Wire your picture or camera into Picture, and its Live Depth into Depth so the rain lands on things. Or right-click the picture and pick "Rain in this scene".
3. Amount is how hard it rains, Wind blows it sideways. Farthest and Nearest rain (Advanced settings) keep it near or far.
4. To look around it, drag on the picture with the middle mouse button. On a phone, press Orbit view, then drag.

## In more detail

Live rain that lands on the real surfaces of a scene. Drops fall through the picture, splash on the floor, run down an umbrella and pour off its rim, and pass behind people. Add it and rain already falls onto a floor. Wire a picture into Picture and its depth into Depth (from Live Depth or AI Depth) so it lands on the things in it.

## Settings

- **Amount**: Drops per second. A few thousand is a shower, 100000 and more is a downpour. Starts at 3500. At least 0.
- **Slow motion**: How fast the rain runs. 1 is natural, lower is slow motion. Starts at 1. Goes from 0.05 to 1.
- **Wind**: Blows the rain left (below 0) or right (above 0). Starts at 0. Goes from -1 to 1.
- **Drop size**: How thick the drops are. Near drops look bigger than far ones. Starts at 1.4 pixels. Goes from 0.5 to 16.
- **Streak** _(advanced)_: How long the streaks are. 0 is round drops. Starts at 1.6. Goes from 0 to 4.
- **Color** _(advanced)_: A color, starting at #dbe8ff.
- **Opacity** _(advanced)_: Starts at 0.6. Goes from 0 to 1.
- **Catch light** _(advanced)_: Drops take the light of the picture around them: bright and coloured near lamps, faint in the dark. Starts at 0.7. Goes from 0 to 1.
- **Rings** _(advanced)_: Rings spreading where drops hit ground that faces up. For wet streets and puddles. Starts at 0. Goes from 0 to 1.
- **Splash** _(advanced)_: How many drops burst when they hit. The others run along the surface and drip off. Starts at 0.6. Goes from 0 to 1.
- **Splash detail** _(advanced)_: Splashes and run-off break into fine, thin spray. 0 gives round beads. Starts at 1. Goes from 0 to 1.
- **Grip** _(advanced)_: How much water clings. Higher runs off more slowly. Starts at 0.15. Goes from 0 to 1.
- **Surface depth** _(advanced)_: How far behind a surface, in depth, rain still hits it. Rain farther back passes behind the thing. Starts at 0.35. Goes from 0.02 to 1.
- **Farthest rain** _(advanced)_: Rain only falls from this depth (0 = far, black in the depth map)... Starts at 0. Goes from 0 to 1.
- **Nearest rain** _(advanced)_: ...to this one (1 = right at the camera, white). Starts at 1. Goes from 0 to 1.
- **Gravity** _(advanced)_: How heavily the drops fall. Starts at 1. Goes from 0.2 to 3.
- **Relief** _(advanced)_: How far things stand out from each other when you look from the side. Starts at 0.6. Goes from 0 to 2.
- **Seed** _(advanced)_: Another number gives another arrangement of drops. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Max drops** _(advanced)_: The most drops kept at once. Lower it if a slow device stutters. Starts at 400000. At least 1000.

## Wires in

- [Picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Depth](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Rain only](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Live Depth](depth-live.md)
- [AI Depth](depth-ai.md)
- [Simulate Points](simulate-points.md)

## See it working

These templates use it. Open one and press play.

- **Rain on your camera** (template): It rains in your room: drops splash on you and the floor and pass behind you, using live depth. Allow the camera and press play.
