# Random Bursts

_Math & Utility_

A number that is 0 most of the time and 1 for a few frames now and then, at random moments. It switches things on and off like a glitch does.

## How to use

1. Add it: it needs no wires, it makes the number by itself.
2. Wire its Number output into the small socket beside any setting (for example the amount of a Shift, or the Hold of a Hold Frame).
3. Use Bursts per second for how often and Length for how many frames each one lasts.
4. Raise Clustering so the bursts come in bunches with quiet gaps. Change Seed for another pattern.

## In more detail

A number that is 0 most of the time and jumps to 1 for a few frames now and then, at random moments, in clusters with calm stretches between. Wire it into any setting to make that setting come and go like a glitch. Repeatable from its seed, and it loops with the project.

## Settings

- **Bursts per second**: Starts at 4. Goes from 0 to 60.
- **Length**: How many frames each burst lasts (25 frames is about one second). Starts at 3. Goes from 1 to 30, whole numbers only.
- **Clustering**: 0 = bursts spread evenly. 1 = a few bunches with long quiet gaps. Starts at 0.65. Goes from 0 to 1.
- **Seed**: Change it for another pattern. Starts at 1. Goes from 0 to 99999, whole numbers only.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Number](../wires/number.md): A single number.

## Connect next

- [Hold Frame](hold-frame.md)
- [Shift](shift.md)
- [Random](random.md)
- [Digital Glitch](glitch.md)

## See it working

These templates use it. Open one and press play.

- **Build your own glitch** (template): A glitch made from small parts: split the colors, tear rows, pixelate patches, and let random bursts switch it on and off. Follow the numbers 1 to 5.
