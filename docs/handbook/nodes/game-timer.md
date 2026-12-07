# Game Timer

_Game_

Counts how long you have been playing.

## How to use

1. Wire its Seconds into a Score Text.
2. Wire a Health's Dead (through a From last frame) into Stop so it freezes when the game is over.

## In more detail

Counts the seconds since the game started. It stops counting while Stop is above 0 (wire a Health's Dead through From last frame), so it shows how long you lasted.

## Settings

This node has no settings. Wire it up and it does its job.

## Wires in

- [Stop](../wires/number.md) _(optional)_: A single number.

## Wires out

- [Seconds](../wires/number.md): A single number.

## Connect next

- [Health](health.md)
- [Score Text](score-text.md)

## See it working

These templates use it. Open one and press play.

- **Swarm Night** (template): Survive the swarm: walk a dark glowing field while waves of enemies close in, your weapon fires by itself, and gems you collect make you stronger.
