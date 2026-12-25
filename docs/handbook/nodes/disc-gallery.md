# Disc Gallery

_Generate_

Shows all your pictures at once, ready to scroll through and open.

## How to use

1. Add it. It shows made-up pictures; add your own to Pictures.
2. Choose River, Wall or Ring and drag Position.
3. Wire Page Input Position into Position and Scroll speed into Speed. On a Page with projects a click opens one.

## In more detail

Many pictures at once, as a river, a wall or a ring. Each one is a sharp picture at rest and melts into streaming discs when it moves fast. Without pictures it shows made-up ones.

## Settings

- **Layout**: Choices: River; Wall; Ring. Starts as River.
- **Pictures**: Your own files: drop them on the node or choose them here.
- **Position**: Which picture is in the middle. The wall turns every tile to its next still. Starts at 0. At least -100000.
- **Speed**: How fast it moves: the discs stream and melt. Starts at 0. Goes from -60 to 60.
- **Open**: One picture becomes the large one. Starts at 0. Goes from 0 to 1.
- **Open picture**: Which one opens: 0 is the first. Starts at 0. At least 0.
- **Hover**: The picture under the mouse, -1 for none. Page Input has it. Starts at -1. At least -1.
- **Open still** _(advanced)_: Which still of the open picture shows: 0 is the picture itself. Page Input Picture number counts it up. A change turns the discs. Starts at 0. At least 0.
- **Stills**: More pictures of each one, in one list: the wall turns to them, the ring shows one on its back. Your own files: drop them on the node or choose them here.
- **Stills per picture**: 0 = shared out evenly. Starts at 0. Goes from 0 to 100, whole numbers only.
- **Pointer X** _(advanced)_: Starts at 0. Goes from -1 to 1.
- **Pointer Y** _(advanced)_: Tips the ring. Starts at 0. Goes from -1 to 1.
- **Background**: A color, starting at #d8d4cc.
- **Soft room**: A light middle, a floor and shaded sides. A switch, on to start with.
- **Floor shadow**: Starts at 1. Goes from 0 to 2.
- **Disc size** _(advanced)_: Starts at 1. Goes from 0.4 to 2.5.
- **Open: place** _(advanced)_: Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1). Each goes from 0 to 1.
- **Open: size** _(advanced)_: Two numbers, starting at 0.8 and 0.8 of the picture size (0 to 1). Each goes from 0.1 to 1.
- **Tall: open place** _(advanced)_: On a tall picture, such as a phone. Two numbers, starting at 0.5 and 0.3 of the picture size (0 to 1). Each goes from 0 to 1.
- **Tall: open size** _(advanced)_: Two numbers, starting at 0.94 and 0.45 of the picture size (0 to 1). Each goes from 0.1 to 1.
- **Big first one** _(advanced)_: The first picture stands larger in the river and the ring. A switch, off to start with.
- **Tile colour** _(advanced)_: Behind see-through pictures on the wall. A color, starting at #2b2723.
- **Still counts** _(advanced)_: How many stills each picture has, in order, like 3 4 2. Text.
- **Wall plan** _(advanced)_: First line: columns rows. Then one line per picture: column row width height, from 0. Text.
- **Tall wall plan** _(advanced)_: Text.

## Wires in

- [Backdrop](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Page Input](page-input.md)
- [Page](page.md)
- [Turning Discs](turning-discs.md)
- [Media Switcher](media-pick.md)

## See it working

These templates use it. Open one and press play.

- **Picture river** (template): A website where all your pictures flow past like a river: fast, they melt into colour; a click opens one. Press Export website.
