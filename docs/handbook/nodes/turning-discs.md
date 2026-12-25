# Turning Discs

_Filter_

Turns one picture into a cloud of discs and back into another picture.

## How to use

1. Wire a picture into Picture A. Without Picture B it turns into its own mirror image.
2. Drag Progress: 0 is A sharp, 1 is B sharp, in between the cloud turns.
3. Wire Page Input Progress into Progress to turn it by scrolling.

## Needs to be wired

- **Picture A** _(needed)_: Wire the first picture.

## In more detail

Two pictures in one cloud of soft discs. Seen from the front it is the first picture, from the side the second, made of the same discs. Progress turns the cloud a quarter turn; at both ends the real picture is sharp.

## Settings

- **Progress**: 0 is A sharp, 1 is B sharp, in between the cloud turns. Starts at 0.15. Goes from 0 to 1.
- **Discs**: Discs across the picture. Phones use at most 178. Starts at 230. Goes from 40 to 360, whole numbers only.
- **Disc size**: Starts at 1. Goes from 0.4 to 2.5.
- **Depth**: How strong the perspective is while it turns. Starts at 1. Goes from 0 to 2.
- **Mess**: How loose the discs get between the two pictures. 0 keeps them on their grid. Starts at 1. Goes from 0 to 1.5.
- **Picture size**: Share of the frame the picture fills. Starts at 0.86. Goes from 0.1 to 1.2.
- **Position**: Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1). Each goes from 0 to 1.
- **Background**: A color, starting at #dbd9d4.
- **Transparent**: No background, to lay it over something else. A switch, off to start with.
- **Floor shadow**: Starts at 0. Goes from 0 to 1.
- **Fly in** _(advanced)_: Flies into the cloud until the discs are huge and soft. Starts at 0. Goes from 0 to 1.
- **Tall: size** _(advanced)_: Picture size on a tall screen (a phone). 0 = as Picture size. Starts at 0.92. Goes from 0 to 1.2.
- **Tall: position** _(advanced)_: Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1). Each goes from 0 to 1.
- **Scroll speed**: Wire Page Input Scroll speed: when the page is thrown fast, the discs stretch into flat streaks. 0 = still. Starts at 0. Goes from -100 to 100.
- **Streaks** _(advanced)_: How long the streaks get at speed. Starts at 1. Goes from 0 to 2.
- **Leave when fast** _(advanced)_: The cloud shrinks away while the page is thrown: for small side pictures. A switch, off to start with.
- **Flat discs** _(advanced)_: 0 = shaded like beads, 1 = plain flat colour. Starts at 0. Goes from 0 to 1.
- **Opens project** _(advanced)_: Makes the picture clickable on a live page: wire Page Input Section. -1 = not clickable. Starts at -1. Goes from -1 to 9999, whole numbers only.
- **Finger pushes**: A finger or the mouse pushes the loose discs apart. Shows Finger X, Finger Y, Press and Stir. A switch, off to start with.
- **Open** _(advanced)_: 0 to 1: the cloud goes to the stage and shows the Stills of one picture. Page Input Open. Starts at 0. Goes from 0 to 1.
- **Open picture** _(advanced)_: Whose Stills: 0 is the first. Starts at 0. At least 0.
- **Open still** _(advanced)_: Which still shows. A change turns the discs. Page Input Picture number. Starts at 0. At least 0.
- **Stills** _(advanced)_: The pictures of every project, in one list. Your own files: drop them on the node or choose them here.
- **Still counts** _(advanced)_: How many stills each picture has, in order, like 3 4 2. Text.
- **Open: place** _(advanced)_: Two numbers, starting at 0.73 and 0.53 of the picture size (0 to 1). Each goes from 0 to 1.
- **Open: size** _(advanced)_: Two numbers, starting at 0.48 and 0.8 of the picture size (0 to 1). Each goes from 0.1 to 1.
- **Tall: open place** _(advanced)_: Two numbers, starting at 0.5 and 0.27 of the picture size (0 to 1). Each goes from 0 to 1.
- **Tall: open size** _(advanced)_: Two numbers, starting at 0.93 and 0.37 of the picture size (0 to 1). Each goes from 0.1 to 1.
- **Tilt**: Shows Pointer X and Pointer Y, which turn the cloud a little. A switch, off to start with.

## Wires in

- [Picture A](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Picture B](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Behind](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Pointer X](../wires/number.md) _(optional)_: A single number.
- [Pointer Y](../wires/number.md) _(optional)_: A single number.
- [Finger X](../wires/number.md) _(optional)_: A single number.
- [Finger Y](../wires/number.md) _(optional)_: A single number.
- [Press](../wires/number.md) _(optional)_: A single number.
- [Stir](../wires/number.md) _(optional)_: A single number.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Media Switcher](media-pick.md)
- [Page Input](page-input.md)
- [Depth Flight](depth-flight.md)

## See it working

These templates use it. Open one and press play.

- **Two faces** (template): A website where a cloud of soft discs turns from one of your pictures into the next as you scroll. Press Export website.
