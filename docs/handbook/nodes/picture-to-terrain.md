# Picture to Terrain

_Terrain_

Makes land from any picture. White parts become peaks, black parts become the lowest ground.

## How to use

1. Wire a picture (a painting, a photo, a gradient, a height map image) into Picture.
2. Wire Terrain into Terrain 3D to see it as land.
3. Raise Smooth if you see steps or noise; turn on Invert if high and low are the wrong way round.

## Needs to be wired

- **Picture** _(needed)_: The picture to turn into land: bright parts become high ground.

## In more detail

Turns a picture into land: bright = high, dark = low. Paint a map, use a photo, or load a height map image.

## Settings

- **Fit**: The land is square. Crop keeps the middle of a wide picture; Stretch squeezes all of it in. Choices: Crop to square; Stretch. Starts as Crop to square.
- **Invert**: Dark becomes high and bright becomes low. A switch, off to start with.
- **Smooth**: Softens the land so the steps and grain of the picture do not show as stairs. Starts at 0.2. Goes from 0 to 1.
- **Detail**: How finely the land is made. More detail gives sharper small rocks and gullies but is slower. On a phone, Low or Medium. Ultra (4096) and Huge (8192) need a lot of graphics memory and time (Huge: minutes, about 1 GB); a device that cannot hold them makes the largest size it can. Choices: Low; Medium; High; Very high; Ultra; Huge. Starts as Medium.

## Wires in

- [Picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Terrain](../wires/terrain.md): A landscape height map.
- [Preview](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Terrain 3D](terrain-3d.md)
- [Mountains](terrain-mountains.md)
