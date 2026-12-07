# Letter Colors

_Generate_

Gives each letter, word or line of a Text its own color. It does nothing alone: it hands a Letter effects wire to a Text.

## How to use

1. Wire the Letter effects output into the Letter effects socket of a Text node. The letters take the colors of the list.
2. Edit the Colors list (2 to 6 colors). Leave the Text's own Color white, or it tints these.
3. Color each: Letter, Word or Line. Style: Take turns (cycle the list), Gradient across the text, or Random from the list.
4. Speed slides the colors along the text; Seed re-rolls Random.

## In more detail

Colors a Text letter by letter, word by word or line by line: cycle through a list of colors, a gradient across the text, or random picks. Wire its Letter effects output into a Text node.

## Settings

- **Colors**: 2 to 6 colors. A list of colors (4 to start with).
- **Color each**: Choices: Letter; Word; Line. Starts as Letter.
- **Style**: Choices: Take turns; Gradient across the text; Random from the list. Starts as Take turns.
- **Speed**: How fast the colors slide along the text (0 = still). Starts at 0. Goes from -20 to 20.
- **Seed**: Change it for a different random look. Starts at 1. Goes from 0 to 9999, whole numbers only.

## Wires in

- [Letter effects](../wires/letters.md) _(optional)_: Effects for the letters of a Text node (typing in, moving letters, letter colors), chained one after another.

## Wires out

- [Letter effects](../wires/letters.md): Effects for the letters of a Text node (typing in, moving letters, letter colors), chained one after another.

## Connect next

- [Text](text.md)
- [Write On](write-on.md)
- [Letter Offset](letter-offset.md)

## See it working

These templates use it. Open one and press play.

- **Typing title** (template): A title that types itself in, each letter in its own color, over a gradient. Change the words in the Text node.
