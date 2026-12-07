# Platformer

_Game_

Makes a character that runs along the blocks, jumps, and falls when the ground is gone (or dug away).

## How to use

1. Wire a Block World's Blocks into this node.
2. Wire a Controller's Steer into Walk and its Button A into Jump. Wire its Gas into Look so pointing the stick down aims below you.
3. Wire Position into a Draw Blocks. To dig and build, send Aim through a From last frame (Position) into the Block World.

## Needs to be wired

- **Blocks** _(needed)_: Wire a Block World's Blocks: the ground to stand on.

## In more detail

A character that walks, falls and jumps on your Block World. Wire the Blocks, then Walk and Jump from a Controller. Its Position tells the camera where it is and its Aim says which block a dig or build would hit.

## Settings

- **Speed**: How fast it walks, in blocks per second. Starts at 7. Goes from 1 to 30.
- **Jump height**: How many blocks high a jump goes. Over 2 climbs a two-block wall. Starts at 2.6. Goes from 0.5 to 8.
- **Gravity**: How hard it falls. Lower is floaty. Starts at 40. Goes from 5 to 120.
- **Start column**: Where it appears, counted from the left edge of the world. It lands on the ground there. Starts at 128. Goes from 1 to 254, whole numbers only.
- **Advanced outputs**: Shows Facing and On ground on the node. A switch, off to start with.

## Wires in

- [Blocks](../wires/blocks.md) _(optional)_: A 2D block world you can dig and build in.
- [Walk](../wires/number.md) _(optional)_: A single number.
- [Jump](../wires/number.md) _(optional)_: A single number.
- [Look](../wires/number.md) _(optional)_: A single number.

## Wires out

- [Position](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Aim](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Facing](../wires/number.md): A single number.
- [On ground](../wires/number.md): A single number.

## Connect next

- [Block World](block-world.md)
- [Draw Blocks](blocks-view.md)
- [Controller](game-controller.md)
- [From last frame](last-frame.md)

## See it working

These templates use it. Open one and press play.

- **Burrow** (template): A dig-and-build side view: walk the hills, dig down into caves for glowing crystals, and build steps back up.
