# 3D Light

_Generate_

A lamp that lights the models of a 3D Scene. Its own picture shows a ball on a floor lit by this lamp only.

## How to use

1. Wire the 3D Model output into the 3D Models of a 3D Scene (or press Add a light on the 3D Scene: it does that for you).
2. Pick Light (Point, Spot or Area), Color and Brightness, and place it with Position. Spot and Area look at the Aim point.
3. For a night look, turn Sunlight and Ambient light down on the 3D Scene. The lamp itself is not drawn: put a small glowing ball there if it should be seen.
4. Wire a Motion into Motion to swing or carry the lamp; Flicker makes it waver like a candle.

## In more detail

A lamp for a 3D Scene: a point light (a bulb), a spot (a desk lamp or a torch) or an area light (a window or a softbox), with its own color and soft shadows. Wire its 3D Model output into a 3D Scene.

## Settings

- **Light**: Point shines all round (a bulb). Spot shines in a cone (a desk lamp, a torch). Area is a glowing rectangle that lights what is in front of it (a window, a softbox). Choices: Point; Spot; Area. Starts as Point.
- **Color**: A color, starting at #ffe6c2.
- **Brightness**: Light falls off with distance: a lamp twice as far away needs about four times as much. Starts at 2.5. Goes from 0 to 50.
- **Reach**: No light beyond this distance. It fades smoothly to nothing there. Starts at 8. Goes from 0.1 to 100.
- **Position X**: Starts at -0.7. Goes from -20 to 20.
- **Position Y**: Starts at 0.9. Goes from -20 to 20.
- **Position Z**: Less than 0 is toward the built-in camera of the 3D Scene. Starts at -0.6. Goes from -20 to 20.
- **Aim X**: Starts at 0. Goes from -20 to 20.
- **Aim Y**: Starts at 0. Goes from -20 to 20.
- **Aim Z**: The point the light looks at. Starts at 0. Goes from -20 to 20.
- **Cone**: How wide the spot opens. Starts at 60 degrees. Goes from 1 to 170.
- **Cone softness**: 0 = a hard edge, 1 = fades all the way from the middle. Starts at 0.35. Goes from 0 to 1.
- **Width**: Starts at 0.8. Goes from 0.01 to 20.
- **Height**: Starts at 0.5. Goes from 0.01 to 20.
- **Size**: How big the glowing part is: bigger gives softer shadows. Nothing closer than this blocks the light, so a bulb model may sit around it. Starts at 0.08. Goes from 0 to 2.
- **Shadows**: The normal picture draws the shadows of up to 4 lamps (the brightest); Raytraced draws all. A switch, on to start with.
- **Flicker** _(advanced)_: Wavers the brightness like a candle or a bad tube. The same every time, and it loops. Starts at 0. Goes from 0 to 1.

## Wires in

- [Motion](../wires/motion.md) _(optional)_: Where a 3D object is and how it is turned (position, rotation, size).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [3D Model](../wires/model.md): A real 3D model made of meshes.
- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [3D Scene](scene-3d.md)
- [Material](material.md)
- [Fog](fog-3d.md)
