# Score Text

_Game_

Puts game numbers on the screen as text, in a corner, readable over anything.

## How to use

1. Wire numbers into A, B and C (for example a Lap Counter's Lap and a Pickups' Collected).
2. Write your text, with {a}, {b} and {c} where the numbers go.
3. Pick a corner, then Merge this Image on top of your game picture.

## In more detail

Shows numbers from your game as words on the screen, like "Lap 2 / 3 Stars 7". Write {a}, {b} and {c} in the text where the numbers should go, and wire numbers into A, B and C. Needs the app to draw fonts (empty in headless runs).

## Settings

- **Text**: {a}, {b} and {c} are replaced by the numbers wired into A, B and C. Text, starting as "Lap {a} / {b}   Stars {c}".
- **A**: Shown where the text says {a}. Starts at 0. At least -1000000000.
- **B**: Shown where the text says {b}. Starts at 0. At least -1000000000.
- **C**: Shown where the text says {c}. Starts at 0. At least -1000000000.
- **Size**: Starts at 48 pixels. Goes from 8 to 400.
- **Color**: Wire a picture to fill the letters with it, stretched over the frame. A color, starting at #ffffff.
- **Where**: Choices: Top left; Top centre; Top right; Bottom left; Bottom right. Starts as Top left.
- **Outline and shadow**: A dark edge so the words can be read over busy pictures. A switch, on to start with.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Lap Counter](lap-counter.md)
- [Pickups](pickups.md)
- [Text](text.md)

## See it working

These templates use it. Open one and press play.

- **Trippy Kart** (template): A neon kart race: drive the twisty road, grab the rainbow gems and finish 3 laps.
- **Burrow** (template): A dig-and-build side view: walk the hills, dig down into caves for glowing crystals, and build steps back up.
- **Swarm Night** (template): Survive the swarm: walk a dark glowing field while waves of enemies close in, your weapon fires by itself, and gems you collect make you stronger.
