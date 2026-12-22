# Texture Scratches

_Generate_

Seamless scratches, white on black, for wear.

## How to use

1. It already works on its own. Set Count, Length and Direction; Spread 360 scatters them every way.
2. Wire the Image into a Material Roughness map or Height map, or into Picture Math to add it to other wear.

## In more detail

Scratches that repeat without a seam: thin white strokes on black, for wear on metal, plastic, paint and glass.

## Settings

- **Count**: Starts at 160. Goes from 1 to 2000, whole numbers only.
- **Length**: 1 would be as long as the picture is wide. Starts at 0.22. Goes from 0.01 to 0.75.
- **Width**: In pixels of a 1024 picture. Starts at 2.5. Goes from 0.5 to 16.
- **Direction**: Starts at 20 degrees. Goes from 0 to 360.
- **Spread**: 0 = all the same way, 360 = every way. Starts at 360 degrees. Goes from 0 to 360.
- **Curve**: Starts at 0.25. Goes from 0 to 1.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Resolution**: Square, whatever the canvas is. Choices: 512; 1024; 2048. Starts as 1024.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Texture Noise](texture-noise.md)
- [Image Math](picture-math.md)
