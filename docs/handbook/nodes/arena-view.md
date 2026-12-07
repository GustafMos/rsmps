# Draw Arena

_Game_

Shows your whole survival game on the screen.

## How to use

1. Wire the Walker's Position into Hero, the Horde's Enemies into Enemies, a Gem Drops' Gems into Gems and an Auto Attack's Shots into Weapon.
2. Wire a Health's Left (0..1) into Health to show the bar under the hero. The picture turns grey at 0.
3. Merge a Score Text over it for the numbers. Raise Zoom to see more of the field.

## Needs to be wired

- **Hero** _(needed)_: Wire the Walker's Position: the picture follows it.

## In more detail

Draws the top-down game: a dark glowing field that scrolls under your hero, the enemies, the gems, your weapon and the hero with a neon trail. It follows the hero. Needs nothing behind it: its picture is complete.

## Settings

- **Zoom**: How many steps fit across the shorter side of the screen. Higher shows more of the field. Starts at 14. Goes from 6 to 40.
- **Hero color**: A color, starting at #4df2ff.
- **Ground color**: The dark color of the field. A color, starting at #0a0821.
- **Neon trail**: A glowing trail behind the hero. A switch, on to start with.

## Wires in

- [Hero](../wires/vector.md) _(optional)_: Three numbers (x, y, z), such as a position or a direction in 3D.
- [Enemies](../wires/crowd.md) _(optional)_: A crowd of moving things, such as enemies (their places and health).
- [Gems](../wires/crowd.md) _(optional)_: A crowd of moving things, such as enemies (their places and health).
- [Weapon](../wires/crowd.md) _(optional)_: A crowd of moving things, such as enemies (their places and health).
- [Health](../wires/number.md) _(optional)_: A single number.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Arena Walker](arena-walker.md)
- [Horde](horde.md)
- [Auto Attack](auto-attack.md)
- [Gem Drops](gem-drops.md)
- [Health](health.md)

## See it working

These templates use it. Open one and press play.

- **Swarm Night** (template): Survive the swarm: walk a dark glowing field while waves of enemies close in, your weapon fires by itself, and gems you collect make you stronger.
