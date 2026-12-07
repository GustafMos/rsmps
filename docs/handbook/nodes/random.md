# Random Number

_Math & Utility_

A repeatable random number in a range. The same seed always gives the same value; optionally a different one for every file in a batch.

## How to use

1. Add it. It needs no wires: it makes a number by itself.
2. Change Smallest, Largest and Seed in the panel until it does what you want. Seed: Change it to get another value. Use different seeds on different Random nodes.
3. Use the Number output: wire it into the small socket beside any setting to make that setting follow it.

## Settings

- **Smallest**: Starts at 0. At least -1000000.
- **Largest**: Starts at 1. At least -1000000.
- **Seed**: Change it to get another value. Use different seeds on different Random nodes. Starts at 1. Goes from 0 to 99999, whole numbers only.
- **Per batch file**: A switch, off to start with.
- **Whole numbers only**: A switch, off to start with.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Number](../wires/number.md): A single number.

## Connect next

- [Animate](animate.md)
- [Delay Number](delay-value.md)
- [Number](value.md)
