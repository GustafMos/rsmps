# Gem Drops

_Game_

Drops gems from fallen enemies and lets your hero pick them up by walking near.

## How to use

1. Wire the Horde's Fallen into Fallen and the Walker's Position into Hero.
2. Wire Gems into a Draw Arena so you can see them.
3. Wire Collected into a Score Text, or into an Auto Attack's Power-up to get stronger.

## Needs to be wired

- **Fallen** _(needed)_: Wire the Horde's Fallen.
- **Hero** _(needed)_: Wire the Walker's Position: who picks them up.

## In more detail

Leaves a glowing gem where each enemy falls. Walk close and the gems fly to you. Gems counts how many you have collected: show it on screen or wire it into an Auto Attack's Power-up to get stronger.

## Settings

- **Pull in from**: How close you need to be for gems to fly to you, in steps. Starts at 4.5. Goes from 0.5 to 20.
- **Most on the ground**: More than this and the oldest fade away. Starts at 150. Goes from 10 to 300, whole numbers only.

## Wires in

- [Fallen](../wires/crowd.md) _(optional)_: A crowd of moving things, such as enemies (their places and health).
- [Hero](../wires/vector.md) _(optional)_: Three numbers (x, y, z), such as a position or a direction in 3D.

## Wires out

- [Gems](../wires/crowd.md): A crowd of moving things, such as enemies (their places and health).
- [Collected](../wires/number.md): A single number.

## Connect next

- [Horde](horde.md)
- [Arena Walker](arena-walker.md)
- [Auto Attack](auto-attack.md)
- [Draw Arena](arena-view.md)

## See it working

These templates use it. Open one and press play.

- **Swarm Night** (template): Survive the swarm: walk a dark glowing field while waves of enemies close in, your weapon fires by itself, and gems you collect make you stronger.
