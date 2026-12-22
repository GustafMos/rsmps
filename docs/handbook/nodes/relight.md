# Relight

_Composite_

Puts new light on a video or photo, with shadows, as if lamps stood in the scene.

## How to use

1. Right-click your video or picture and pick "Relight this". Or wire it into Image and a depth map into Depth.
2. Drag the lamp on the picture, and use the handle beside it to take it behind the subject. Three-point light (Do more) adds a classic set.
3. Turn Original light down for a night look, and Light in the air up to see beams.

## Needs to be wired

- **Image** _(needed)_: The video or photo to light.

## In more detail

Lights a video or photo again, from any direction, using its depth: soft directional light, shadows, shine and a glow in the air. Wire your picture and a depth map (Live Depth or AI Depth), then wire Light nodes to place the lamps.

## Settings

- **Original light**: How much of the picture’s own light stays. 0 is dark except for your lamps. Starts at 0.35. Goes from 0 to 1.
- **Light in the air**: Glow around each lamp, as in haze or smoke. Things in front of a lamp hide it. Starts at 0.05. Goes from 0 to 1.
- **Shadows**: A switch, on to start with.
- **Shininess**: Highlights on the surfaces, as on skin or wet things. Starts at 0.15. Goes from 0 to 1.
- **Depth amount** _(advanced)_: How deep the depth map is in 3D. More gives stronger shading and longer shadows. Not used with the depth a 3D Scene sends along (Output AOVs): that one is exact. Starts at 2. Goes from 0.1 to 8.
- **Smoothness** _(advanced)_: Evens out a grainy or stepped depth map without crossing its edges. Starts at 0.5. Goes from 0 to 1.
- **Surface detail** _(advanced)_: Takes fine relief from the brightness of the picture. Starts at 0.25. Goes from 0 to 1.
- **Round edges** _(advanced)_: Rounds off the outlines of near things, so a lamp behind them draws a rim of light. Starts at 0.8. Goes from 0 to 1.
- **Shadow thickness** _(advanced)_: How thick things are taken to be when they cast shadows. Starts at 0.8. Goes from 0.05 to 4.
- **Use a camera** _(advanced)_: Show a socket where you wire a 3D Camera that matches the one your picture was made with. A switch, off to start with.

## Wires in

- [Image](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Depth](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Lights](../wires/model.md) _(optional)_: A real 3D model made of meshes. Takes several wires.
- [Only here](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Light pass](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Light](light-3d.md)
- [Live Depth](depth-live.md)
- [AI Depth](depth-ai.md)

## See it working

These templates use it. Open one and press play.

- **Relight a video** (template): New light on your camera or your own video, with shadows and glow from depth. Allow the camera and press play, then select the Light and move it around.
