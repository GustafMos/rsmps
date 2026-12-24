# Endless Road

_Generate_

Drives a car down an endless road past your pictures on billboards.

## How to use

1. Add it: the car is already driving past made-up billboards. Add your own to Pictures and one line each to Names.
2. For a web page wire Page Input Position into Position and turn Drive by itself off.
3. Wire Page Input Open, Open project and Hover too: a click on a billboard pulls the car over.
4. Wire Lane, Gas, Brake and Taps to let visitors drive. Events adds cones, balloons and ramps.

## In more detail

A low poly road without end with a car on it, past billboards with your pictures and road signs with your names. Each project drives through its own landscape. Made-up pictures show at once.

## Settings

- **Pictures**: One or more per project, one project after the other. Your own files: drop them on the node or choose them here.
- **Names**: One line per project, for the road signs: Title|Second line, 2026. Text.
- **Per item**: How many pictures each project has: "3 2 4". One number means all have that many. Empty = one each. Text.
- **Position**: How many projects the car has passed. Wire Page Input Position. Starts at 0. At least -100000.
- **Drive by itself**: The car drives one project length in each loop. Turn off when Position moves it. A switch, on to start with.
- **Speed**: Projects per second: streaks and a wider view. Wire Page Input Scroll speed. Starts at 0. Goes from -60 to 60.
- **Steer**: Moves the car left and right. Wire Page Input Pointer X. Starts at 0. Goes from -1 to 1.
- **Lane** _(advanced)_: Which side the car drives, -1 left to 1 right. Wire Page Input Lane. Starts at 0. Goes from -1 to 1.
- **Gas** _(advanced)_: Engine hum and squat while held. Wire Page Input Gas. Starts at 0. Goes from 0 to 1.
- **Brake** _(advanced)_: Lights the brake lamps. Wire Page Input Brake. Starts at 0. Goes from 0 to 1.
- **Tap** _(advanced)_: Each new count makes the car squat. Wire Page Input Taps. Starts at 0. At least 0.
- **Hover**: The project pointed at, 0 = the first, -1 = none. Wire Page Input Hover. Starts at -1. Goes from -1 to 1000, whole numbers only.
- **Open**: 1 = the car has pulled over at a billboard. Starts at 0. Goes from 0 to 1.
- **Open project**: Which project Open pulls over at, 0 = the first. Starts at 0. Goes from 0 to 1000, whole numbers only.
- **Open picture**: Which picture of the open project is on its billboard. Starts at 0. At least 0.
- **Looks**: Landscape of each project, one name per line, taken in turn. Empty = all. Violet night, Meadow noon, Golden evening, Paper day, Pagoda blossom, Dry summer, Red night, Hot thermal, Teal night, Moon, Dusk violet, Above clouds, Town night, Snow. Text.
- **Cut-outs**: Transparent pictures for Events, numbered from 1. Your own files: drop them on the node or choose them here.
- **Events**: One line per project, commas between: tunnel rings 1, tunnel rainbow, sky 2 spin (badge, float, sit), train, plane 3, fall 4, figures 5 6, cones, balloons, ramps, fly, moon. Text.
- **Car**: A switch, on to start with.
- **Car colour**: A color, starting at #e51f18.
- **Number plate**: Text, starting as "GO".
- **Camera height**: Starts at 1. Goes from 0.5 to 2.5.
- **Road bend**: Starts at 1. Goes from 0 to 2.
- **Scenery**: Starts at 1. Goes from 0 to 1.
- **Stretch length** _(advanced)_: Metres of road for each project. Starts at 240. Goes from 80 to 800.
- **Lengths** _(advanced)_: How long each project's road is compared with the others: "1.35 1 1". 1.9:0.6 keeps 0.6 of it for after the last billboard. Empty = all the same. Text.
- **Open: place** _(advanced)_: Two numbers, starting at 0.7 and 0.5 of the picture size (0 to 1). Each goes from 0 to 1.
- **Open: size** _(advanced)_: Two numbers, starting at 0.5 and 0.64 of the picture size (0 to 1). Each goes from 0.1 to 1.
- **Tall: open place** _(advanced)_: On a tall picture, such as a phone. Two numbers, starting at 0.5 and 0.24 of the picture size (0 to 1). Each goes from 0 to 1.
- **Tall: open size** _(advanced)_: Two numbers, starting at 0.93 and 0.36 of the picture size (0 to 1). Each goes from 0.1 to 1.
- **Signs wait** _(advanced)_: On a live page the overhead signs stay away until the visitor first drives, or nine seconds pass, and a little beyond. A switch, off to start with.
- **Sign font** _(advanced)_: For signs and the plate (.woff2 or .ttf). Your own files: drop them on the node or choose them here.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Page Input](page-input.md)
- [Page](page.md)
- [Disc Gallery](disc-gallery.md)
- [TV Wall](tv-wall.md)

## See it working

These templates use it. Open one and press play.

- **Road trip** (template): A website that drives down an endless road past your pictures on billboards; scroll to drive, click one to pull over. Press Export website.
