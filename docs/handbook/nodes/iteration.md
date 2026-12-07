# Iteration

_Math & Utility_

Inside a Repeat group: the number of the current pass (0, 1, 2...), the same as a fraction 0..1, and the pass count. Wire it into any parameter to change it from pass to pass.

## How to use

1. Add it. It needs no wires: it makes a number by itself.
2. Its outputs are Index, Fraction and Count: wire the ones you need into the nodes that use them.

## Settings

- **Pass**: Set it in the panel and watch what changes.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Index](../wires/number.md): A single number.
- [Fraction](../wires/number.md): A single number.
- [Count](../wires/number.md): A single number.

## Connect next

- [Animate](animate.md)
- [Batch Item](item.md)
