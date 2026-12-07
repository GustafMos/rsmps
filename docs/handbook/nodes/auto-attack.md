# Auto Attack

_Game_

Hurts the enemies near your hero, all the time, with no button.

## How to use

1. Wire the Walker's Position into From and the Horde's Enemies into Enemies.
2. Wire Hits through a From last frame (set to Crowd) into the Horde's Hits. Wire Shots into a Draw Arena's Weapon.
3. Pick a Weapon style. Wire a Gem Drops' Gems into Power-up to get stronger as you collect.

## Needs to be wired

- **From** _(needed)_: Wire the Walker's Position: where it attacks from.
- **Enemies** _(needed)_: Wire the Horde's Enemies: who it attacks.

## In more detail

Your weapon. It attacks by itself, nothing to press. Pick blades that spin around you, shots at the nearest enemies, or a ring that pulses outward. Collecting gems makes it stronger when you wire Gems into Power-up.

## Settings

- **Weapon style**: Choices: Spinning blades; Shots at enemies; Pulse ring. Starts as Spinning blades.
- **Damage**: How hard each hit is. A usual enemy has 10. Starts at 7. Goes from 1 to 100.
- **Speed**: Hits per second (blades), shots per second, or pulses per second. Starts at 2.5. Goes from 0.2 to 12.
- **Reach**: How far it reaches, in steps. Blades stay close, shots go further. Starts at 6. Goes from 2 to 20.
- **How many**: Blades around you, or enemies hit by each volley. Not used by the pulse ring. Starts at 3. Goes from 1 to 8, whole numbers only.

## Wires in

- [From](../wires/vector.md) _(optional)_: Three numbers (x, y, z), such as a position or a direction in 3D.
- [Enemies](../wires/crowd.md) _(optional)_: A crowd of moving things, such as enemies (their places and health).
- [Power-up](../wires/number.md) _(optional)_: A single number.

## Wires out

- [Hits](../wires/crowd.md): A crowd of moving things, such as enemies (their places and health).
- [Shots](../wires/crowd.md): A crowd of moving things, such as enemies (their places and health).

## Connect next

- [Horde](horde.md)
- [Arena Walker](arena-walker.md)
- [Draw Arena](arena-view.md)
- [Gem Drops](gem-drops.md)
- [From last frame](last-frame.md)

## See it working

These templates use it. Open one and press play.

- **Swarm Night** (template): Survive the swarm: walk a dark glowing field while waves of enemies close in, your weapon fires by itself, and gems you collect make you stronger.
