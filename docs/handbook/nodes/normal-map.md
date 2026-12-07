# Normal Map

_Filter_

Turns a picture, its silhouette or a height picture into a normal map (the blue-purple picture that tells a light which way each pixel faces).

## How to use

1. Wire a picture into Image.
2. You can also wire a picture into Height (optional).
3. Change Height from, Strength and Bevel width in the panel until it looks right. Strength: Height of white above black (Shape bevel: height of the bevel), in pixels. Bigger = steeper normals.
4. Use the Normal map output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Turns a picture, its silhouette or a height picture into a normal map (the blue-purple picture that tells a light which way each pixel faces). Wire it into the Normal map input of Material 2D, a Material node or a game engine to light flat sprites. Pixel art mode works per art pixel and can snap the tilt to 4 or 8 directions for clean sprite normals. Flat = (0.5, 0.5, 1).

## Settings

- **Height from**: Brightness raises what is bright. Shape bevel rounds the silhouette (the picture's transparency). Height input uses the picture wired to Height (white = high); without one it falls back to brightness. Choices: Brightness; Shape bevel; Height input. Starts as Brightness.
- **Strength**: Height of white above black (Shape bevel: height of the bevel), in pixels. Bigger = steeper normals. Starts at 6 pixels. Goes from 0 to 200.
- **Bevel width**: Starts at 8 pixels. Goes from 0.5 to 200.
- **Smoothing**: Softens the height before the slopes are taken: removes noise and 8-bit stair steps. Starts at 1 pixels. Goes from 0 to 60.
- **Invert height**: Swaps bumps and dents. A switch, off to start with.
- **Green channel**: OpenGL: green points up (Unity, Godot, Blender, Material 2D). DirectX: green points down (Unreal). A normal map used the wrong way round looks lit from the opposite side vertically. Choices: OpenGL, Y up; DirectX, Y down. Starts as OpenGL, Y up.
- **Tilt directions**: Snap the direction each pixel tilts to 8 or 4 compass directions: clean, readable normals on sprites. Use it with an art grid (Pixelate) or a Pixel size. Choices: Smooth; 8 directions; 4 directions. Starts as Smooth.
- **Pixel size**: 0 = automatic: follow the incoming image (after a masked Pixelate the work happens on its pixel grid). Above 0 = work on a grid of this many px per art pixel, even on a full-resolution image. Chunky AND much faster, because the effect runs on the small grid and is scaled back up. Wire Pixelate's Pixel size in, or pick it under Same pixel size as..., to line effects up. Starts at 0 pixels. Goes from 0 to 256, whole numbers only.
- **Tileable edges**: Wraps around the picture edges so a repeating texture gets a normal map that repeats without a seam. A switch, off to start with.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Height](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Normal map](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Scan Line Relief](line-modulation.md)
- [Displace by Map](displace-map.md)
