# Block World

_Game_

Makes the world of blocks for a dig-and-build game, and changes it when you dig or build.

## How to use

1. Pick a Seed: every number is a different world. Wire Blocks into a Platformer and into a Draw Blocks.
2. To dig and build, wire a Controller's Button B into Dig and Button C into Build.
3. Wire the Platformer's Aim (through a From last frame set to Position) into both Dig at and Build at. Dig breaks that block, Build puts one there if it is empty.

## Needs to be wired

- **Dig at** _(needed)_: Wire the block to dig (a Platformer's Aim, through From last frame).

## In more detail

A world of blocks to dig and build in: grass hills, dirt, stone, caves and shiny crystals, different for every Seed. Send it to a Platformer (to walk on it) and a Draw Blocks (to see it). It remembers every block you dig or place while the game plays.

## Settings

- **Seed**: Another number, another world. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Cave amount**: How many caves there are under the ground. Starts at 0.5. Goes from 0 to 1.
- **Crystal amount**: How many shiny crystals are hidden in the stone. Starts at 0.5. Goes from 0 to 1.
- **Grass**: A color, starting at #80ed52.
- **Dirt**: A color, starting at #cc6142.
- **Stone**: A color, starting at #5c4f8c.
- **Crystal**: A color, starting at #33ffe0.
- **Built blocks**: A color, starting at #ffbd47.
- **Tunnel wall**: The dark wall seen behind caves and holes. A color, starting at #26173d.

## Wires in

- [Dig at](../wires/vector.md) _(optional)_: Three numbers (x, y, z), such as a position or a direction in 3D.
- [Build at](../wires/vector.md) _(optional)_: Three numbers (x, y, z), such as a position or a direction in 3D.
- [Dig](../wires/number.md) _(optional)_: A single number.
- [Build](../wires/number.md) _(optional)_: A single number.

## Wires out

- [Blocks](../wires/blocks.md): A 2D block world you can dig and build in.
- [Crystals](../wires/number.md): A single number.

## Connect next

- [Platformer](platformer.md)
- [Draw Blocks](blocks-view.md)
- [From last frame](last-frame.md)
- [Controller](game-controller.md)

## See it working

These templates use it. Open one and press play.

- **Burrow** (template): A dig-and-build side view: walk the hills, dig down into caves for glowing crystals, and build steps back up.
