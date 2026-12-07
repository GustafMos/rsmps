# Draw Blocks

_Game_

Shows your block world and your character on the screen.

## How to use

1. Wire a Block World's Blocks and a Platformer's Position into this node. Wire the Platformer's Aim too to see the frame on the next block you would dig.
2. Merge its Image over a Gradient sky (Gradient is the background, this is the foreground).
3. Raise Zoom to see more blocks across, lower it to see closer.

## Needs to be wired

- **Blocks** _(needed)_: Wire a Block World's Blocks.
- **Player** _(needed)_: Wire a Platformer's Position: the camera follows it.

## In more detail

Draws a Block World as a side view that follows your character: grass, dirt, stone, caves, glowing crystals, and the little character with a frame on the block you would dig. The sky is see-through, so merge it over a Gradient.

## Settings

- **Zoom**: How many blocks fit across the screen. Starts at 20. Goes from 6 to 80.
- **Show aim frame**: A frame on the block a dig or build would hit. A switch, on to start with.
- **Character color**: A color, starting at #ff6b8c.
- **Crystals sparkle**: A switch, on to start with.

## Wires in

- [Blocks](../wires/blocks.md) _(optional)_: A 2D block world you can dig and build in.
- [Player](../wires/vector.md) _(optional)_: Three numbers (x, y, z), such as a position or a direction in 3D.
- [Aim](../wires/vector.md) _(optional)_: Three numbers (x, y, z), such as a position or a direction in 3D.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Block World](block-world.md)
- [Platformer](platformer.md)

## See it working

These templates use it. Open one and press play.

- **Burrow** (template): A dig-and-build side view: walk the hills, dig down into caves for glowing crystals, and build steps back up.
