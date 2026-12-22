# Light

_Generate_

A lamp that lights the models of a 3D Scene, or your video through Relight. Its own picture shows a ball on a floor lit by this lamp only.

## How to use

1. Wire it into a 3D Scene, a Relight or a Depth Smoke (3D Model output). On those, Add a light does it for you; on a video, right-click and pick Relight this.
2. Drag the lamp on the picture; the upright handle beside it takes it nearer or behind the subject (behind = a rim of light). Pick Light (Point, Spot, Area or Sun), Color and Brightness here.
3. For a night look, turn Sunlight and Ambient light down on the 3D Scene. Tick Show lamp to see the lamp itself.
4. Wire a Motion into Motion to swing or carry the lamp; Flicker makes it waver like a candle.

## In more detail

A lamp you place in 3D: a point light (a bulb), a spot (a desk lamp or a torch), an area light (a window or a softbox) or a sun, with its own color and soft shadows. Wire it into a 3D Scene or a Relight: the same lamp lights 3D models and real video.

## Settings

- **Light**: Point shines all round (a bulb). Spot shines in a cone (a desk lamp, a torch). Area is a glowing rectangle that lights what is in front of it (a window, a softbox). Sun is parallel light from Position toward Aim: only the direction counts, not the distance. The sun of a 3D Scene stays on: its Sunlight setting turns it to 0. Choices: Point; Spot; Area; Sun. Starts as Point.
- **Color**: A color, starting at #ffe6c2.
- **Brightness**: Light falls off with distance: a lamp twice as far away needs about four times as much. A Sun has no falloff: 2.5 lights a white face fully. Starts at 2.5. Goes from 0 to 50.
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
- **Size**: How big the glowing part is: bigger gives softer shadows. Nothing closer than this blocks the light, so a bulb model may sit around it. For a Sun it is how soft its shadows are. Starts at 0.08. Goes from 0 to 2.
- **Shadows**: The normal picture draws the shadows of up to 4 lamps (the brightest); Raytraced draws all. A switch, on to start with.
- **Show lamp**: The lamp itself in the 3D Scene: a glowing ball, or a panel for an area light. It does not block its own light. Relight does not draw it. A switch, off to start with.
- **Flicker** _(advanced)_: Wavers the brightness like a candle or a bad tube. The same every time, and it loops. Starts at 0. Goes from 0 to 1.

## Wires in

- [Motion](../wires/motion.md) _(optional)_: Where a 3D object is and how it is turned (position, rotation, size).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [3D Model](../wires/model.md): A real 3D model made of meshes.
- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [3D Scene](scene-3d.md)
- [Relight](relight.md)
- [Depth Smoke](smoke-from-depth.md)
- [Material](material.md)
- [Fog](fog-3d.md)

## See it working

These templates use it. Open one and press play.

- **Relight a video** (template): New light on your camera or your own video, with shadows and glow from depth. Allow the camera and press play, then select the Light and move it around.
- **Three-point light** (template): A character on a floor lit by a warm Key, a cool Fill and a Rim light from behind. Tap a lamp on the picture and drag it, also behind the figure.
