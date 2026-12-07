# Horde

_Game_

Makes the swarm: it spawns just outside the screen, chases your hero, and grows wave after wave.

## How to use

1. Wire the Walker's Position into Chase this.
2. Wire Enemies into an Auto Attack and a Draw Arena. Wire Touching into a Health's Damage.
3. Wire the Auto Attack's Hits through a From last frame (Crowd) into Hits, so your weapon can hurt them.

## Needs to be wired

- **Chase this** _(needed)_: Wire the Walker's Position: who they chase.

## In more detail

A swarm of enemies that walks at your hero from every side, more every wave. They get hurt by the Hits you wire in, and when one falls it shows up in Fallen so a Gem Drops can leave a gem. Tougher kinds join in later waves.

## Settings

- **Start with**: How many enemies are there at the start. Starts at 16. Goes from 1 to 100, whole numbers only.
- **More each wave**: How many more enemies each new wave brings (a little more as waves go on). Starts at 8. Goes from 0 to 50.
- **Seconds per wave**: How long a wave lasts. Starts at 14 seconds. Goes from 3 to 120.
- **Enemy speed**: How fast the usual enemy walks, in steps per second. Your hero walks at 6. Starts at 2.6. Goes from 0.5 to 8.
- **Toughness**: How much it takes to bring one down. 2 means twice as much. Starts at 1. Goes from 0.2 to 10.
- **Seed**: Another number, another swarm. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Most at once**: No more than this many enemies at one time (keeps the game fast). Starts at 300. Goes from 20 to 300, whole numbers only.
- **Come in from**: How far from the hero they appear, in steps. Past the edge of the screen. Starts at 17. Goes from 8 to 40.

## Wires in

- [Chase this](../wires/vector.md) _(optional)_: Three numbers (x, y, z), such as a position or a direction in 3D.
- [Hits](../wires/crowd.md) _(optional)_: A crowd of moving things, such as enemies (their places and health).
- [Freeze](../wires/number.md) _(optional)_: A single number.

## Wires out

- [Enemies](../wires/crowd.md): A crowd of moving things, such as enemies (their places and health).
- [Touching](../wires/number.md): A single number.
- [Fallen](../wires/crowd.md): A crowd of moving things, such as enemies (their places and health).
- [Defeated](../wires/number.md): A single number.
- [Wave](../wires/number.md): A single number.

## Connect next

- [Arena Walker](arena-walker.md)
- [Auto Attack](auto-attack.md)
- [Health](health.md)
- [Gem Drops](gem-drops.md)
- [Draw Arena](arena-view.md)
- [From last frame](last-frame.md)

## See it working

These templates use it. Open one and press play.

- **Swarm Night** (template): Survive the swarm: walk a dark glowing field while waves of enemies close in, your weapon fires by itself, and gems you collect make you stronger.
