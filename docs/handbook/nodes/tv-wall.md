# TV Wall

_Generate_

Builds a wall of old televisions that play your pictures.

## How to use

1. Add it: a made-up pile appears. Drag Open to fly into one set.
2. Add your files to Pictures. Per item says how many belong to each project.
3. For a web page wire Page Input Hover, Open, Open project and Picture number, then its picture into a Page.

## In more detail

A pile of old tube televisions in a dim shop, each playing its own pictures and lighting the room. Point at one and it glows; open it and you fly into its picture. A made-up pile shows at once.

## Settings

- **Pictures**: The stills of every project, one project after the other. Your own files: drop them on the node or choose them here.
- **Per item**: How many pictures each project has: "3 2 4". One number means all have that many. Empty = one each. Text.
- **Names**: One line per project. A set shows its name when pointed at. Text.
- **Sets**: One line per set: model (trin wide wood port combo cube toy), project number, then a letter, c1, dx=0.2, lean=0.1, side, roll. Empty lines split rows, bottom first. "stack x z turn" starts a tower aside. Empty = a pile is built. Text.
- **Tall sets**: The pile for tall screens. Empty = a tall pile of its own, or the same text if Sets is written. Text.
- **Position**: Each whole step moves every set on to its next picture. Wire Page Input Position. Starts at 0. At least -100000.
- **Cut every**: Seconds a set stays on a picture. 0 = never changes by itself. Starts at 6. Goes from 0 to 120.
- **Pointer X**: Looks left and right. Wire Page Input Pointer X. Starts at 0. Goes from -1 to 1.
- **Pointer Y**: Looks up and down. Starts at 0. Goes from -1 to 1.
- **Turn**: Walks round the pile, to the towers at the sides. Starts at 0. Goes from -1 to 1.
- **Turn reach** _(advanced)_: How far Turn 1 goes round, in radians. Starts at 0.44. Goes from 0 to 1.2.
- **Lift**: Raises or lowers the camera. Wire Page Input Look Y. Starts at 0. Goes from -1 to 1.
- **Finger X** _(advanced)_: Wire Page Input Finger X and Finger Y: Open flies into the very set that was tapped. Starts at -1. Goes from -1 to 1.
- **Finger Y** _(advanced)_: Starts at -1. Goes from -1 to 1.
- **Taps** _(advanced)_: Wire Page Input Taps, Tap X and Tap Y for Tap fixes roll. Starts at 0. At least 0.
- **Tap X** _(advanced)_: Starts at 0. Goes from -1 to 1.
- **Tap Y** _(advanced)_: Starts at 0. Goes from -1 to 1.
- **Tap fixes roll** _(advanced)_: On a web page the first tap on a rolling set only steadies its picture. A switch, off to start with.
- **Menu view** _(advanced)_: Wire Page Input Menu view: scenes and credits darken, one scene shows whole. Starts at 0. Goes from 0 to 4, whole numbers only.
- **Shade per item** _(advanced)_: Text shade of each project: left bottom ends all none. Empty = Text shade for all. Text.
- **Hover**: The project pointed at, 0 = the first, -1 = none. Wire Page Input Hover. Starts at -1. Goes from -1 to 1000, whole numbers only.
- **Open**: 1 flies into one set until its picture fills the frame. Starts at 0. Goes from 0 to 1.
- **Open item**: Which project Open flies into, 0 = the first. Starts at 0. Goes from 0 to 1000, whole numbers only.
- **Open picture**: Which picture of the open project shows. Starts at 0. At least 0.
- **Letters until**: Share of the loop the screens with a letter show it before they tune in one by one. Starts at 0. Goes from 0 to 1.
- **Neon sign**: Words over the pile. Empty = no sign. Text, starting as "ON AIR".
- **Sign colour** _(advanced)_: A color, starting at #ff336b.
- **Room colour** _(advanced)_: Tints the walls and the floor. White = as built. A color, starting at #ffffff.
- **Floor reflection**: A switch, on to start with.
- **Bloom**: Starts at 1. Goes from 0 to 2.
- **Dust** _(advanced)_: A switch, on to start with.
- **Cables** _(advanced)_: Cables, a remote and tapes on the floor. A switch, on to start with.
- **Text shade** _(advanced)_: Darkens part of an open picture, under words laid over it. Choices: None; Left; Bottom; All over; Top and bottom. Starts as None.
- **Switch off** _(advanced)_: Folds the open picture to a line. Starts at 0. Goes from 0 to 1.
- **Depth pictures** _(advanced)_: One per picture, white = near: the open picture sways in depth. Your own files: drop them on the node or choose them here.
- **Framing** _(advanced)_: Width, height, middle height, sign height, sign width. Empty = fitted to the pile. Text.
- **Tall framing** _(advanced)_: Text.
- **Screen font** _(advanced)_: For letters and names (.woff2 or .ttf). Your own files: drop them on the node or choose them here.
- **Sign font** _(advanced)_: Your own files: drop them on the node or choose them here.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Page](page.md)
- [Page Input](page-input.md)

## See it working

These templates use it. Open one and press play.

- **TV wall** (template): A website as a pile of old televisions: point at one and it glows, click it and you fly into its picture. Add your pictures and press Export website.
