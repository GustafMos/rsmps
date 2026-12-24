# Particle Reveal

_Filter_

Makes a picture gather out of drifting particles or soft cloud, and come apart again.

## How to use

1. Wire your picture into Picture. It is shown half gathered.
2. Drag Amount: 0 is nothing, 1 is exactly your picture. Look switches between Cloud and Discs.
3. To change one picture into another, wire the first one into From picture.
4. To animate, wire an LFO or Keyframes into Amount, or right-click the picture and use Set up in one step, then Form from particles.

## Needs to be wired

- **Picture** _(needed)_: Wire the picture that should gather.

## In more detail

A picture gathers out of drifting particles or soft cloud and dissolves again. Amount 0 is nothing (or the From picture), 1 is exactly the picture. Wire a Depth map so near parts arrive first. Animate Amount with an LFO or Keyframes.

## Settings

- **Amount**: 0 = nothing (or the From picture), 1 = exactly the picture. Wire a number or keyframes here to animate it. Starts at 0.5. Goes from 0 to 1.
- **Look**: Choices: Cloud (Soft wispy puffs, like smoke); Discs (Small round lit beads). Starts as Cloud.
- **Particle size**: 1 = a 220th of the long side. Very small sizes are limited so the particle count stays manageable. Starts at 1. Goes from 0.25 to 6.
- **Scatter**: How far the particles fly apart. Starts at 1. Goes from 0 to 3.
- **Swirl**: How much they curl on the way. Starts at 1. Goes from 0 to 2.
- **Near parts first**: Above 0 the near (bright) parts of the depth map arrive first, below 0 the far parts. Starts at 0.5. Goes from -1 to 1.
- **Drift**: How often the loose particles circle: per loop (whole, so it loops exactly) or per second. 0 = still. Starts at 1 cycles per loop, or per second (the unit button). Goes from 0 to 16, whole numbers only.
- **Uneven arrival** _(advanced)_: 0 = all particles move together. Higher = they arrive one after another. Starts at 0.5. Goes from 0 to 1.
- **Seed** _(advanced)_: Another seed gives another arrangement. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Red**: A switch, on to start with.
- **Green**: A switch, on to start with.
- **Blue**: A switch, on to start with.
- **Alpha**: A switch, on to start with.
- **Brightness from**: 0 to 1 = everything. 0 to 0.3 = only the shadows. 0.7 to 1 = only the highlights. Starts at 0. Goes from 0 to 1.
- **Brightness to**: 0 to 1 = everything. 0 to 0.3 = only the shadows. Starts at 1. Goes from 0 to 1.
- **Softness**: How gently the edge of the brightness range fades. Starts at 0.05. Goes from 0 to 0.5.
- **Invert**: Flip what is affected: the brightness range and the mask. A switch, off to start with.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [From picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Depth map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Morph / Transition](transition.md)
- [Pixel Reveal](pixel-reveal.md)
- [LFO](animate.md)
- [Keyframes](keyframes.md)

## See it working

These templates use it. Open one and press play.

- **Picture from cloud** (template): A colorful orb gathers out of soft cloud over a dark sky, rests, and drifts apart again. Put your picture in its place.
