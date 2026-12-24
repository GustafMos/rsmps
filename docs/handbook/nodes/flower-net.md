# Flower Net

_Generate_

Shows how your projects belong together, one flower open at a time.

## How to use

1. Add it: made-up projects appear. Drag Position to open the next one.
2. Write your own in Projects, one per line: Name | tags | #colour. Add their pictures to Pictures.
3. For a web page wire Page Input Position, Hover, Open and Open project, then its picture into a Page.

## In more detail

Your projects as glass buds tied by striped cords to what they share. The open one springs into a flower of its pictures and the ground takes its colour. Without projects it shows made-up ones.

## Settings

- **Pictures**: The stills of every project, one project after the other. The first of each is its face. Your own files: drop them on the node or choose them here.
- **Projects**: One line per project: Name | tags, with commas | #colour. Projects with the same tag are tied; the tag names the cord. Colour is optional. Text.
- **Position**: Which project is open, 0 = the first. Between two, the flower moves over. Starts at 0. At least -100000.
- **Per item** _(advanced)_: How many pictures each project has: "3 2 4". One number means all have that many. Empty = shared out evenly. Text.
- **Open**: 1 curls the petals round the edge and the picture gets large. Starts at 0. Goes from 0 to 1.
- **Open picture** _(advanced)_: Which project Open makes large, 0 = the first. Starts at 0. Goes from 0 to 1000, whole numbers only.
- **Hover**: The project under the mouse, -1 for none. Page Input has it. Starts at -1. Goes from -1 to 1000, whole numbers only.
- **Pointer X** _(advanced)_: The eyes follow it and the net turns a little. Starts at 0. Goes from -1 to 1.
- **Pointer Y** _(advanced)_: Starts at 0. Goes from -1 to 1.
- **Sway** _(advanced)_: The gentle breathing and turning. 0 holds still. Starts at 1. Goes from 0 to 2.
- **Words corner** _(advanced)_: Keeps the names out of the bottom left corner, where the words of a page sit: share of the width and height. Two numbers, starting at 0.26 and 0.24 of the picture size (0 to 1). Each goes from 0 to 0.6.
- **Font** _(advanced)_: For the names (.woff2 or .ttf). Your own files: drop them on the node or choose them here.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Page Input](page-input.md)
- [Page](page.md)
- [Disc Gallery](disc-gallery.md)

## See it working

These templates use it. Open one and press play.

- **Flower net** (template): A website where your projects are glass buds on striped cords and one opens as a flower of pictures. Press Export website.
