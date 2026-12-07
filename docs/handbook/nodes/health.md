# Health

_Game_

Keeps your hero's health and says when the game is over.

## How to use

1. Wire the Horde's Touching into Damage.
2. Wire Left (0..1) into a Draw Arena's Health to show a bar under the hero.
3. Wire Dead through a From last frame into the Walker's Slow down and the Horde's Freeze, and show a "Game over" text with it.

## Needs to be wired

- **Damage** _(needed)_: Wire the Horde's Touching: the more enemies touch, the faster it drains.

## In more detail

Your hero's health. It drains while enemies touch you and the game is over when it is empty. Wire the Horde's Touching into Damage. Dead turns to 1 at the end: send it through a From last frame to freeze the hero and the swarm.

## Settings

- **Most health**: How much health you start with. Starts at 100. Goes from 1 to 1000.
- **Hurt per second**: Health lost every second for each enemy touching you. Starts at 6. Goes from 0.1 to 200.

## Wires in

- [Damage](../wires/number.md) _(optional)_: A single number.
- [Heal](../wires/number.md) _(optional)_: A single number.

## Wires out

- [Health](../wires/number.md): A single number.
- [Left (0..1)](../wires/number.md): A single number.
- [Dead](../wires/number.md): A single number.

## Connect next

- [Horde](horde.md)
- [Arena Walker](arena-walker.md)
- [Game Timer](game-timer.md)
- [From last frame](last-frame.md)

## See it working

These templates use it. Open one and press play.

- **Swarm Night** (template): Survive the swarm: walk a dark glowing field while waves of enemies close in, your weapon fires by itself, and gems you collect make you stronger.
