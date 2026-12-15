# Region Overlay

_Detect & Track_

Draws boxes, brackets and labels on the regions, on top of your picture.

## How to use

1. Wire your picture into Picture.
2. Wire the Regions of a Detect node (through Track, so each box keeps its number) into Regions (boxes).
3. Pick a Style, a color and whether to show labels.

## Needs to be wired

- **Picture** _(needed)_: The picture to draw on.
- **Regions (boxes)** _(needed)_: The things to draw boxes around: they come from a Detect node.

## In more detail

Draws a detection HUD over the image: boxes, rounded boxes, corner brackets, ellipses or crosshairs, with optional glow, fill, center dot and text labels. Turn on "Overlay only" to get just the HUD on transparent so it can be exported with alpha.

## Settings

- **Style**: Choices: Box; Rounded box; Corner brackets; Ellipse; Crosshair. Starts as Corner brackets.
- **Line width**: Starts at 3 pixels. Goes from 0.5 to 100.
- **Color**: Wire a picture to paint the boxes pixel by pixel (when Color per id is off). A color, starting at #40f2d9.
- **Color per id**: Colors come from the palette, picked by the region id (use Track for steady ids). A switch, off to start with.
- **Palette** _(advanced)_: A list of colors (8 to start with).
- **Bracket length** _(advanced)_: Fraction of the box's shorter side. Starts at 0.25. Goes from 0.02 to 1.
- **Corner radius** _(advanced)_: Starts at 16 pixels. Goes from 0 to 500.
- **Fill**: Starts at 0. Goes from 0 to 1.
- **Glow radius** _(advanced)_: Starts at 12 pixels. Goes from 0 to 200.
- **Glow strength** _(advanced)_: 0 = no glow. Starts at 0. Goes from 0 to 4.
- **Center dot** _(advanced)_: A switch, off to start with.
- **Dot size** _(advanced)_: Starts at 4 pixels. Goes from 0.5 to 100.
- **Text label**: Needs the app (text drawing is not available in headless runs). A switch, on to start with.
- **Label text** _(advanced)_: Tokens: {label} {id} {score} {index}. Text, starting as "{label} #{id}".
- **Label size** _(advanced)_: Starts at 16 pixels. Goes from 6 to 120.
- **Overlay only**: Transparent background. A switch, off to start with.

## Wires in

- [Picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Regions (boxes)](../wires/regions.md) _(needed)_: Areas found in the picture (such as faces or objects), each with a box.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Detect Motion](detect-motion.md)
- [Blob Tracker](detect-blobs.md)
- [Tracker](track.md)
- [Effects On Regions](region-fx.md)

## See it working

These templates use it. Open one and press play.

- **Every thing its own look** (template): Colorful shapes drift across a dark picture and every one gets its own effect and a name tag, even as it moves. Swap the shapes for a camera or video to do it to real things.
- **Boxes on moving things** (template): Finds everything that moves in your clip and draws a numbered box on it. Works best with a steady camera.
