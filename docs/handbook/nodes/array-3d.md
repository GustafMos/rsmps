# 3D Array

_Generate_

Makes many copies of a 3D model (or of a flat picture) and places them in a grid, tunnel, ring or spiral.

## How to use

1. Wire a 3D Model into 3D Model (the 3D Model output of a 3D Object, 3D Character or 3D Modeler) to copy real 3D. Or wire a picture into Picture for flat cards, which is much cheaper.
2. Pick a layout, then set how many copies and how far apart (Count and Spacing). Card size is how big each copy is.
3. Optional: wire a Camera to look around, a Material to change the look, and use Travel or Turn to make the copies move and loop.
4. If both a 3D Model and a Picture are wired, the 3D Model is used.

## In more detail

Many copies of a real 3D model (wire a 3D Model from 3D Object, 3D Character or 3D Modeler), or of a flat picture (cheaper), laid out as a grid, a tunnel of rings receding away, a carousel ring or a helix. Copies can stream towards the camera forever (they wrap round), fade into fog, and change hue or color from copy to copy. Uses the same Camera node as 3D Object. One draw call per part of the model, up to 20,000 copies.

## Settings

- **Layout**: Choices: Grid; Tunnel; Ring / carousel; Helix. Starts as Grid.
- **Output size**: Choices: Project canvas; Same as picture. Starts as Project canvas.
- **Count X**: Grid: across. Tunnel and ring: cards around the circle. Starts at 5. Goes from 1 to 1000, whole numbers only.
- **Count Y**: Grid: down. Ring: rows stacked up the cylinder. Starts at 3. Goes from 1 to 1000, whole numbers only.
- **Count Z**: Grid and tunnel: depth. Helix: number of cards. Starts at 8. Goes from 1 to 1000, whole numbers only.
- **Spacing X**: Starts at 1.2. Goes from 0.01 to 50.
- **Spacing Y**: Grid and ring: between rows. Helix: rise per card. Starts at 1.2. Goes from 0.01 to 50.
- **Spacing Z**: Starts at 1.5. Goes from 0.01 to 50.
- **Card / model size**: Scene units. A picture card is this wide (the height follows the picture). A 3D model copy is this big along its longest side. Starts at 1. Goes from 0.01 to 50.
- **Radius**: Starts at 2. Goes from 0 to 100.
- **Turn per step** _(advanced)_: Tunnel: each ring is turned this much more than the one before. Helix: angle between cards. Starts at 12 degrees. Goes from -360 to 360.
- **Card roll per step** _(advanced)_: Each deeper card is rolled this much about the view axis. Starts at 0 degrees. Goes from -360 to 360.
- **Tops outward** _(advanced)_: A switch, off to start with.
- **Travel**: Spacings the stream moves along Z (helix: up), per loop (whole) or per second. Cards wrap round so it never ends. 0 = still. Starts at 0 cycles per loop, or per second (the unit button). Goes from -32 to 32, whole numbers only.
- **Turn** _(advanced)_: Spins the ring / tunnel / helix about its axis. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Show card backs** _(advanced)_: Backs show the picture mirrored. A switch, on to start with.
- **Crisp** _(advanced)_: Nearest-neighbor when a card is shown larger than its picture. A switch, off to start with.
- **Color steps follow** _(advanced)_: Choices: Follows card; Follows depth. Starts as Follows card.
- **Hue shift per card** _(advanced)_: By depth: per 1/1024 of the depth range. Starts at 0 degrees. Goes from -180 to 180.
- **Card brightness** _(advanced)_: Brightness change per card. Starts at 0. Goes from -0.5 to 0.5.
- **Color gradient** _(advanced)_: Choices: Off; Multiply; Fill. Starts as Off.
- **Near color** _(advanced)_: Color of the near (first) card. A color, starting at #ff4d33.
- **Far color** _(advanced)_: Color of the far (last) card. A color, starting at #3380ff.
- **Depth fog** _(advanced)_: A switch, off to start with.
- **Fog color** _(advanced)_: With transparency in the color, far cards fade out instead of fading to a color. A color, starting at #000000.
- **Fog starts** _(advanced)_: Distance from the camera. Starts at 4. Goes from 0 to 500.
- **Fully fogged at** _(advanced)_: Starts at 14. Goes from 0.1 to 500.
- **Sheet columns** _(advanced)_: The picture is a sheet of equal sprites: each card shows one. Starts at 1. Goes from 1 to 64, whole numbers only.
- **Sprite sheet rows** _(advanced)_: Starts at 1. Goes from 1 to 64, whole numbers only.
- **Sprite pick** _(advanced)_: Which sprite each card shows. Choices: In order; Random. Starts as In order.
- **Seed** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Light azimuth** _(advanced)_: Only used while a Material is wired: it lights every card, with the normal of each card (and the normal map of the Material). Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Cel shading** _(advanced)_: Posterises the light into a few flat bands. Great for pixel art. A switch, off to start with.
- **Shading bands** _(advanced)_: Starts at 3. Goes from 2 to 8, whole numbers only.

## Wires in

- [3D Model](../wires/model.md) _(optional)_: A real 3D model made of meshes.
- [Picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Material](../wires/material.md) _(optional)_: What the surface of a 3D object looks like (color, shine, texture).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [3D Object](object-3d.md)
- [3D Character](character-3d.md)
- [3D Modeler](modeler-3d.md)
