# Depth Stabilizer

_Composite_

Makes a shaky depth picture calm and whole, and tells you how things move in it.

## How to use

1. Wire a depth picture into Depth, or press Steady this depth on Live Depth or AI Depth.
2. Raise Steady if it still shimmers. Fill holes closes the black spots of a depth camera.
3. Wire Motion into an effect that takes a flow picture, or Normals into Facing Mask.

## Needs to be wired

- **Depth** _(needed)_: Wire a depth picture into Depth

## In more detail

Calms a flickering depth picture from Live Depth, AI Depth or a depth camera, fills the black holes a depth camera leaves, and also gives how everything moves and which way each surface faces. White is near. Everything runs on your own device.

## Settings

- **Steady**: Calms flicker where nothing moves. Higher is calmer. Moving outlines stay sharp. Starts at 0.7. Goes from 0 to 0.95.
- **Fill holes**: Closes black spots inside things, where a depth camera saw nothing. A switch, on to start with.
- **Smooth**: Calms speckle between neighboring points. 0 is off. Starts at 0.3. Goes from 0 to 1.
- **Near is**: Some depth cameras show near things as black. The output is always white for near. Choices: White; Black. Starts as White.

## Wires in

- [Depth](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Depth](../wires/image.md): A picture (one frame of a picture or video).
- [Motion](../wires/image.md): A picture (one frame of a picture or video).
- [Normals](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Live Depth](depth-live.md)
- [AI Depth](depth-ai.md)
- [Facing Mask](facing-mask.md)
