# Bands

_Generate_

A gray picture of stripes, each a random gray that changes every few frames. It is the pattern behind tearing rows.

## How to use

1. Add it: you already see the stripes. It needs no wires.
2. Wire its Image output into the Map socket of a Shift node: every row now slides by its own amount.
3. Use Count for more or fewer rows, and Thick and thin for stripes of different heights.
4. Lower Stripes lit so only some rows move. Set Change every to 0 to keep the same stripes.

## In more detail

A gray picture of stripes, each stripe a random gray that changes every few frames. Wire it into the Map of a Shift to tear the picture row by row: gray rows stay, lighter ones slide one way and darker ones the other. Unlit stripes stay mid gray, which means "no move".

## Settings

- **Direction**: Choices: Rows; Columns. Starts as Rows.
- **Count**: How many stripes. Starts at 40. Goes from 1 to 400, whole numbers only.
- **Thick and thin**: 0 = all stripes the same size. 1 = a mix of thin and thick ones. Starts at 0.5. Goes from 0 to 1.
- **Change every**: Frames between new random grays. 0 = never change. Starts at 3. Goes from 0 to 240, whole numbers only.
- **Stripes lit**: The share of stripes that get a random gray. The rest stay mid gray (no move in a Shift). Starts at 1. Goes from 0 to 1.
- **Seed**: Change it for another pattern. Starts at 1. Goes from 0 to 99999, whole numbers only.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Shift](shift.md)
- [Cells](cells.md)
- [Random Bursts](random-bursts.md)

## See it working

These templates use it. Open one and press play.

- **Build your own glitch** (template): A glitch made from small parts: split the colors, tear rows, pixelate patches, and let random bursts switch it on and off. Follow the numbers 1 to 5.
