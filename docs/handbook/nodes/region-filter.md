# Filter Regions

_Detect & Track_

Keeps only some of the regions, for example only the biggest one or only the ones called "person".

## How to use

1. Wire regions into Regions to filter.
2. Choose what to keep: label, score, id or position in the list.
3. Wire the result into any region node.

## Needs to be wired

- **Regions to filter** _(needed)_: The list of regions to pick from.

## In more detail

Keeps only some of the regions: by label, minimum score, id, or position in the list (for example only the largest, or only region number 3).

## Settings

- **Label contains**: Comma-separated words, e.g. "person, car". Put ! in front to exclude: "!blob". Empty = any. Text.
- **Minimum score**: Starts at 0. Goes from 0 to 1.
- **Only these ids**: Comma-separated ids from Track. Empty = any. Text.
- **Order by**: Choices: Keep order; Largest first; Smallest first; Best score first; Left to right; Top to bottom; Closest to center first. Starts as Keep order.
- **Start at number**: 0 is the first region after ordering. Starts at 0. Goes from 0 to 1000, whole numbers only.
- **Count**: Order by Largest, start at 0, count 1 = only the largest. Starts at 0. Goes from 0 to 1000, whole numbers only.
- **Remove these**: A switch, off to start with.

## Wires in

- [Regions to filter](../wires/regions.md) _(needed)_: Areas found in the picture (such as faces or objects), each with a box.

## Wires out

- [Regions](../wires/regions.md): Areas found in the picture (such as faces or objects), each with a box.

## Connect next

- [Tracker](track.md)
- [Transform Regions](region-transform.md)
