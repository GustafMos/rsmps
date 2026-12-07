# Write On

_Generate_

Types your text in, letter by letter (or word by word). It does nothing alone: it hands a Letter effects wire to a Text.

## How to use

1. Wire the Letter effects output into the Letter effects socket of a Text node. Press play: the text types itself in.
2. Speed is how many letters appear each second. Pick "Set by hand" to drag Progress yourself (or wire a number into it).
3. Choose Letters or Words to decide what appears one at a time. Fade makes each one fade in softly instead of popping.
4. Turn on Blinking cursor for a typewriter bar. Chain another effect (Letter Offset, Letter Colors) by wiring it into this one's Letter effects socket.

## In more detail

Makes the letters of a Text appear one after another, like typing. Wire its Letter effects output into a Text node. Needs a Text node to do anything.

## Settings

- **How**: Choices: Types by itself; Set by hand. Starts as Types by itself.
- **Speed**: How many letters (or words) appear each second. Starts at 10. Goes from 0.1 to 200.
- **Wait first**: Seconds before the first letter appears. Starts at 0 seconds. Goes from 0 to 60.
- **Progress**: 0 = nothing shown, 1 = all of the text shown. Wire a number to animate it. Starts at 0.5. Goes from 0 to 1.
- **One at a time**: Choices: Letters; Words. Starts as Letters.
- **Fade**: 0 = each letter pops in. Higher = each fades in over a few letters. Starts at 0. Goes from 0 to 1.
- **Blinking cursor**: A bar after the last letter, like a typewriter. A switch, off to start with.

## Wires in

- [Letter effects](../wires/letters.md) _(optional)_: Effects for the letters of a Text node (typing in, moving letters, letter colors), chained one after another.

## Wires out

- [Letter effects](../wires/letters.md): Effects for the letters of a Text node (typing in, moving letters, letter colors), chained one after another.

## Connect next

- [Text](text.md)
- [Letter Offset](letter-offset.md)
- [Letter Colors](letter-colors.md)

## See it working

These templates use it. Open one and press play.

- **Typing title** (template): A title that types itself in, each letter in its own color, over a gradient. Change the words in the Text node.
