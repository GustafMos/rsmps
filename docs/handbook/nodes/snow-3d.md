# Snowfall

_Fire, Smoke & Water_

Snow over your picture or 3D scene that falls in depth and hides behind the things in front of it.

## How to use

1. Add it. Snow already falls over black.
2. Wire your picture into Picture. For a 3D Scene wire the same Camera into Camera and the scene's Depth output into Depth, so flakes go behind things and stay put when the camera moves.
3. Amount and Size set how heavy it is, Wind blows it sideways, Swirl lets the flakes dance. Shape "Square" gives hard pixel flakes for a retro look.

## In more detail

Snow falling in real 3D: near flakes are big and quick, far ones small, and they pass behind things. Add it and snow already falls over black. Wire a picture in, and for a 3D Scene also its Camera and Depth.

## Settings

- **Amount**: Flakes in the box of air round the camera. Starts at 4000. At least 0.
- **Size**: Width of a flake in scene units. Near ones look bigger. Starts at 0.025. Goes from 0.002 to 1.
- **Fall speed**: Scene units a second. Starts at 0.35. Goes from 0 to 5.
- **Wind**: Sideways speed: below 0 blows left, above 0 right. Starts at 0.1. Goes from -3 to 3.
- **Swirl**: How much the flakes wander as they fall. Starts at 0.4. Goes from 0 to 2.
- **Shape**: Soft round flakes, or hard square pixels for a retro look. Choices: Soft; Square. Starts as Soft.
- **Color** _(advanced)_: A color, starting at #edf5ff.
- **Opacity** _(advanced)_: Starts at 0.85. Goes from 0 to 1.
- **Catch light** _(advanced)_: Flakes take the light of the picture behind them: faint in the dark, bright by a lamp or a bright sky. Starts at 0.6. Goes from 0 to 1.
- **Box depth** _(advanced)_: How far the snowing air reaches from the camera, in scene units. The same Amount in a bigger box is thinner snow. Starts at 8. Goes from 0.5 to 200.
- **Seed** _(advanced)_: Another number gives another arrangement of flakes. Starts at 1. Goes from 0 to 9999, whole numbers only.

## Wires in

- [Picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Depth](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [3D Scene](scene-3d.md)
- [Rain](rain-on-depth.md)
- [Fog](fog-3d.md)
