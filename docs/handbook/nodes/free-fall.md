# Free Fall

_Generate_

Drops a figure through the sky, past your pictures.

## How to use

1. Add it: a made-up figure is already falling. Wire a cut-out of a person into Figure, add your own to Pictures.
2. For a web page set Page Input Moves to Fall and steer, wire Position and turn Fall by itself off.
3. Wire Lane, Taps, Tap X and Tap Y too; Open and Open project turn to a picture. Opening scene adds a title.

## In more detail

A person falls through a sky of drifting clouds, past stacks of your pictures that break apart when hit. Each project has its own sky colours. Made-up pictures show at once.

## Settings

- **Pictures**: One or more per project, one project after the other. Your own files: drop them on the node or choose them here.
- **Per item**: How many pictures each project has: "3 2 4". One number means all have that many. Empty = one each. Text.
- **Names**: One line per project: its name, shown under the pointer. Text.
- **Things**: Cut-outs with a see-through background that fly past. Empty = made-up ones. Your own files: drop them on the node or choose them here.
- **Position**: How many projects have gone past. Wire Page Input Position. Starts at 0. At least -100000.
- **Fall by itself**: Falls one project length in each loop. Turn off when Position moves it. A switch, on to start with.
- **Speed**: Projects per second: longer streaks, a trail. Wire Page Input Scroll speed. Starts at 0. Goes from -60 to 60.
- **Steer**: Moves the figure left and right. Wire Page Input Pointer X. Starts at 0. Goes from -1 to 1.
- **Kick**: 1 jolts the figure and shakes the view. Wire Page Input Press: a tap or a held finger does it. Starts at 0. Goes from 0 to 1.
- **Lane**: Where the visitor has steered. Wire Page Input Lane: the figure banks and overshoots on a live page. Starts at 0. Goes from -1 to 1.
- **Taps**: Each new tap kicks the figure and swats what is under the finger. Wire Page Input Taps. Starts at 0. At least 0.
- **Tap X** _(advanced)_: Wire Page Input Tap X. Starts at 0. Goes from -1 to 1.
- **Tap Y** _(advanced)_: Wire Page Input Tap Y. Starts at 0. Goes from -1 to 1.
- **Opening scene**: At the top the figure is huge and shrinks as the fall begins, under your title. Needs Fall by itself off. A switch, off to start with.
- **Title**: Big words in the sky at the start, a line for each line. Text.
- **Line under title**: A few words at the bottom of the start. Text.
- **Title font** _(advanced)_: Your own files: drop them on the node or choose them here.
- **Full world**: More things in the air by sky, drifting clouds, streaming stars and a tunnel in a spiral sky. A switch, off to start with.
- **Tunnel picture** _(advanced)_: Which picture of the project covers the walls of the tunnel in a spiral sky. Starts at 1. Goes from 1 to 40, whole numbers only.
- **Hover**: The project pointed at, 0 = the first, -1 = none. Wire Page Input Hover. Starts at -1. Goes from -1 to 1000, whole numbers only.
- **Open**: 1 = facing the picture of one project. Starts at 0. Goes from 0 to 1.
- **Open project**: Which project Open turns to, 0 = the first. Starts at 0. Goes from 0 to 1000, whole numbers only.
- **Open picture**: Which picture of the open project is shown. Starts at 0. At least 0.
- **Skies**: Sky of each project, one name per line, taken in turn. Empty = all. Blue sky, Pink evening, Candy, Red heat, Thermal, Deep sea, Space, Spiral. Text.
- **Clouds**: Starts at 1. Goes from 0 to 1.
- **Confetti**: Starts at 1. Goes from 0 to 3.
- **Things by item** _(advanced)_: One line per project: the numbers of the Things that fly past there. Empty = all, 0 = none. Text.
- **Placed things** _(advanced)_: One per line: thing number, position, across (-5 to 5), back (-3 to 4), height. Text.
- **Open: place** _(advanced)_: Two numbers, starting at 0.7 and 0.5 of the picture size (0 to 1). Each goes from 0 to 1.
- **Open: size** _(advanced)_: Two numbers, starting at 0.5 and 0.64 of the picture size (0 to 1). Each goes from 0.1 to 1.
- **Tall: open place** _(advanced)_: On a tall picture, such as a phone. Two numbers, starting at 0.5 and 0.24 of the picture size (0 to 1). Each goes from 0 to 1.
- **Tall: open size** _(advanced)_: Two numbers, starting at 0.93 and 0.36 of the picture size (0 to 1). Each goes from 0.1 to 1.

## Wires in

- [Figure](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Page Input](page-input.md)
- [Page](page.md)
- [Endless Road](endless-road.md)
- [Disc Gallery](disc-gallery.md)

## See it working

These templates use it. Open one and press play.

- **Free fall** (template): A website where a figure falls through the sky past your pictures; scroll to fall, click one to face it. Press Export website.
