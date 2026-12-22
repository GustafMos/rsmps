# Particles

_Generate_

Dust, snow, rain, sparks, bubbles, fireflies, confetti or twinkling stars.

## How to use

1. It already works on its own. To feed it, wire a picture into Size from.
2. Change Type, Amount and Size in the panel until it looks right. Amount: Roughly how many particles are on screen. Very large particles limit this.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## In more detail

Dust, snow, rain, sparks, bubbles, fireflies, confetti or twinkling stars. Wire a picture, a shape or text into Particle picture and every particle is drawn as that, moving like the chosen type. Handles thousands of particles and loops exactly.

## Settings

- **Type**: Choices: Dust motes; Snow; Rain; Sparks / embers; Bubbles; Fireflies; Confetti; Twinkling stars. Starts as Snow.
- **Amount**: Roughly how many particles are on screen. Very large particles limit this. Starts at 300. Goes from 1 to 20000, whole numbers only.
- **Size**: Starts at 10 pixels. Goes from 0.5 to 300.
- **Speed**: How many times each particle lives its life, per loop or per second. Higher = faster. Starts at 1 cycles per loop, or per second (the unit button). Goes from 1 to 16, whole numbers only.
- **Turn direction**: 0 keeps the type’s natural direction (snow falls, sparks rise). Positive turns clockwise. Starts at 0 degrees. Goes from -180 to 180.
- **Spread**: Random variation of each particle’s direction. Starts at 25 degrees. Goes from 0 to 360.
- **Type colors**: Use the type's own colors. A switch, on to start with.
- **Color A**: Wire a picture to paint the particles by where they are on screen. A color, starting at #ffffff.
- **Color B**: A color, starting at #b3d9ff.
- **Opacity**: Starts at 1. Goes from 0 to 1.
- **Soft edges**: Off = crisp hard-edged particles (good for pixel art). A switch, on to start with.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Turn**: Used when something is wired into Particle picture. Like the type: confetti tumbles and flips, rain and sparks point along their path, the others stay upright. Choices: Like the type; Upright; Point where it goes; Spin. Starts as Like the type.
- **Color it**: Multiply the picture by the particle colors (the type colors, or Color A / B). White text or shapes take the colors fully. Off = the picture's own colors. A switch, off to start with.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Particle picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Image to 3D](image-to-3d.md)
