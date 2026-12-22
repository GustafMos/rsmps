# Material 2D

_Stylize_

Makes a flat picture look like a real surface: chrome, plastic, glass, clay, toon, hologram...

## How to use

1. Wire a picture into Image.
2. You can also wire a material into Material and a picture into Height (optional).
3. Change Surface shape, Bevel width and Depth in the panel until it looks right. Bevel width: Also the relief height of the Brightness shape and of a Height picture.
4. Its outputs are Image, Normal map and Height: wire the ones you need into the nodes that use them.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Makes a flat picture look like a real surface: chrome, plastic, glass, clay, toon, hologram... The picture's shape (its transparency) is the object; it gets a bevel, a normal map or a height picture, and real lighting from a Material node, with a light you can aim, move or animate. A black logo on transparent becomes a chrome logo; a pixel sprite gets crisp lit edges. Wire a Background to refract footage through the shape. Outputs the normal map and height it used.

## Settings

- **Surface shape**: Where the relief comes from when no Height or Normal map is wired. Bevel rounds the silhouette; Brightness raises what is bright; Flat adds none. Choices: Bevel; Brightness; Flat. Starts as Bevel.
- **Bevel profile** _(advanced)_: Choices: Round; Chisel; Pillow; Flat with edge. Starts as Round.
- **Bevel width**: Also the relief height of the Brightness shape and of a Height picture. Starts at 16 pixels. Goes from 0.5 to 400.
- **Depth**: 0 = flat. Higher = steeper slopes, more dramatic light. Starts at 1. Goes from 0 to 4.
- **Smoothing**: Softens the relief of Brightness shapes and Height pictures (8-bit pictures stair-step without it). Starts at 1.5 pixels. Goes from 0 to 60.
- **Fine detail** _(advanced)_: Adds relief from the picture's own brightness on top of the shape: paper grain, brush strokes, pixel texture. Starts at 0. Goes from 0 to 2.
- **Normal strength** _(advanced)_: Starts at 1. Goes from 0 to 3.
- **Flip normal Y** _(advanced)_: Off = OpenGL normal maps (green points up; what Normal Map and most game tools write). On = DirectX maps. A switch, off to start with.
- **Color from**: Automatic: the Material's color when a Material is wired (a black logo still becomes chrome), the picture's own colors when none is. Choices: Automatic; Picture; Material; Both multiplied. Starts as Automatic.
- **Light angle**: Where the light comes from, clockwise from the top: 0 = above, 90 = from the right, -45 = top left. Starts at -45 degrees. Goes from -180 to 180.
- **Light height**: 90 = straight at the picture (flat light), low = raking light that shows every bump. Starts at 50 degrees. Goes from 5 to 90.
- **Light color**: A color, starting at #ffffff.
- **Intensity**: Starts at 1. Goes from 0 to 4.
- **Ambient** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Fill light** _(advanced)_: A second light, usually dimmer and colored, from another side. Starts at 0. Goes from 0 to 2.
- **Fill angle** _(advanced)_: Starts at 135 degrees. Goes from -180 to 180.
- **Fill color** _(advanced)_: A color, starting at #8cb3ff.
- **Posterize light** _(advanced)_: Flat bands instead of smooth shading. On pixel art this gives crisp pixel bevels. A switch, off to start with.
- **Light steps** _(advanced)_: Starts at 3. Goes from 2 to 8, whole numbers only.
- **Light sweep** _(advanced)_: How many times the light circles the picture: per loop (whole) or per second. 0 = still. Starts at 0 cycles per loop, or per second (the unit button). Goes from -8 to 8, whole numbers only.
- **Shadow**: A soft shadow under the shape, away from the light. 0 = none. Starts at 0. Goes from 0 to 1.
- **Shadow distance** _(advanced)_: Small = contact shadow, large = drop shadow. Starts at 8 pixels. Goes from 0 to 200.
- **Shadow blur** _(advanced)_: Starts at 6 pixels. Goes from 0 to 100.
- **Shadow color** _(advanced)_: A color, starting at #000000.
- **Field detail** _(advanced)_: Resolution of the silhouette distance field (the bevel). Static pictures are cached; on video this is rebuilt every frame, so Draft is much cheaper. Choices: Draft; Normal; High. Starts as Normal.
- **Pixel size** _(advanced)_: 0 = automatic: follow the incoming image (after a masked Pixelate the work happens on its pixel grid). Above 0 = work on a grid of this many px per art pixel, even on a full-resolution image. Chunky AND much faster, because the effect runs on the small grid and is scaled back up. Wire Pixelate's Pixel size in, or pick it under Same pixel size as..., to line effects up. Starts at 0 pixels. Goes from 0 to 256, whole numbers only.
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

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Material](../wires/material.md) _(optional)_: What the surface of a 3D object looks like (color, shine, texture).
- [Height](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Normal map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Environment](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Background](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Normal map](../wires/image.md): A picture (one frame of a picture or video).
- [Height](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Light Leak](light-leak.md)

## See it working

These templates use it. Open one and press play.

- **Lit 2D logo** (template): Flat text turned into a bevelled gold object lit by a sweeping light. Replace the text with your logo.
