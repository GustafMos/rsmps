# Batch Item

_Math & Utility_

Which file of a batch is being processed: its number, how many there are, and its position from 0 to 1.

## How to use

1. Add it. It needs no wires: it makes a number by itself.
2. Its outputs are Item number (0, 1, 2…), Total items and Position (0..1): wire the ones you need into the nodes that use them.

## Settings

This node has no settings. Wire it up and it does its job.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Item number (0, 1, 2…)](../wires/number.md): A single number.
- [Total items](../wires/number.md): A single number.
- [Position (0..1)](../wires/number.md): A single number.

## Connect next

- [Combine XYZ](combine-xyz.md)
- [Iteration](iteration.md)
- [Motion Path](keyframes-xy.md)
