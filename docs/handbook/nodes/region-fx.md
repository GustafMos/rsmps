# Effects On Regions

_Detect & Track_

Applies an effect only to the things a Detect node found, such as pixelating everything that moves.

## How to use

1. Wire your picture into Picture.
2. Wire the regions of a Detect node (through Track) into Regions (boxes).
3. Pick an effect for Effect A. To use your own effect instead, wire it into Effect A picture. See-through parts of your effect show the original picture.

## Needs to be wired

- **Picture** _(needed)_: The picture to change.
- **Regions (boxes)** _(needed)_: The boxes to change: they come from a Detect node.

## In more detail

Applies an effect only inside the regions (boxes) found by a Detect node: pixelate or blur the moving things, invert the bright ones, and so on. Pick a built-in effect for Effect A and it just works. For anything fancier, build your own effect branch from the same picture and wire it into an Effect picture socket. See-through parts of an effect show the original picture. With several effects, choose which region gets which. Where regions overlap, the smallest one wins.

## Settings

- **Effect A**: Built-in effects need no wiring. To use your own effect instead, wire a picture into the matching Effect picture socket. Choices: From its wire (Uses the picture wired into this effect. Nothing happens until you wire one); Off (Not used. A picture wired into this effect picture socket is still used); Pixelate (Big blocky pixels, for example to hide faces); Blur (Soft focus, for example to hide a number plate); Invert (Flips the colors to a negative); Black and white (Removes the color); Tint (Colors the area with the color below); Brighten (Makes the area lighter or glowing); Darken (Makes the area darker); Outline (Turns the area into a line drawing); Hide, see through (Makes the area see through, so what is behind shows); Solid color (Covers the area with the color below, like a censor bar. A see-through color lets the picture show); Dither (Few colours with a dot pattern, like old computer screens. More amount, bigger dots and fewer colours); Oil Slick (Rainbow colours that swirl like oil on water or a soap bubble, and slowly move); Smear (Drags the picture sideways into streaks, like a smudged wet painting. More amount, longer streaks); Voxels (Chunky blocks with a light top-left edge and dark bottom-right edge, so they look like little cubes. More amount, bigger blocks). Starts as Pixelate.
- **A amount**: How strong the built-in effect is. For Pixelate, Dither and Voxels, how big the blocks are; for Blur and Smear, how far it spreads. Starts at 1. Goes from 0 to 1.
- **A color**: A color, starting at #ff7326.
- **Effect B**: Choices: From its wire (Uses the picture wired into this effect. Nothing happens until you wire one); Off (Not used. A picture wired into this effect picture socket is still used); Pixelate (Big blocky pixels, for example to hide faces); Blur (Soft focus, for example to hide a number plate); Invert (Flips the colors to a negative); Black and white (Removes the color); Tint (Colors the area with the color below); Brighten (Makes the area lighter or glowing); Darken (Makes the area darker); Outline (Turns the area into a line drawing); Hide, see through (Makes the area see through, so what is behind shows); Solid color (Covers the area with the color below, like a censor bar. A see-through color lets the picture show); Dither (Few colours with a dot pattern, like old computer screens. More amount, bigger dots and fewer colours); Oil Slick (Rainbow colours that swirl like oil on water or a soap bubble, and slowly move); Smear (Drags the picture sideways into streaks, like a smudged wet painting. More amount, longer streaks); Voxels (Chunky blocks with a light top-left edge and dark bottom-right edge, so they look like little cubes. More amount, bigger blocks). Starts as Off.
- **B amount**: Starts at 1. Goes from 0 to 1.
- **B color**: A color, starting at #ff7326.
- **Effect C** _(advanced)_: Choices: From its wire (Uses the picture wired into this effect. Nothing happens until you wire one); Off (Not used. A picture wired into this effect picture socket is still used); Pixelate (Big blocky pixels, for example to hide faces); Blur (Soft focus, for example to hide a number plate); Invert (Flips the colors to a negative); Black and white (Removes the color); Tint (Colors the area with the color below); Brighten (Makes the area lighter or glowing); Darken (Makes the area darker); Outline (Turns the area into a line drawing); Hide, see through (Makes the area see through, so what is behind shows); Solid color (Covers the area with the color below, like a censor bar. A see-through color lets the picture show); Dither (Few colours with a dot pattern, like old computer screens. More amount, bigger dots and fewer colours); Oil Slick (Rainbow colours that swirl like oil on water or a soap bubble, and slowly move); Smear (Drags the picture sideways into streaks, like a smudged wet painting. More amount, longer streaks); Voxels (Chunky blocks with a light top-left edge and dark bottom-right edge, so they look like little cubes. More amount, bigger blocks). Starts as Off.
- **C amount** _(advanced)_: Starts at 1. Goes from 0 to 1.
- **C color** _(advanced)_: A color, starting at #ff7326.
- **Effect D** _(advanced)_: Choices: From its wire (Uses the picture wired into this effect. Nothing happens until you wire one); Off (Not used. A picture wired into this effect picture socket is still used); Pixelate (Big blocky pixels, for example to hide faces); Blur (Soft focus, for example to hide a number plate); Invert (Flips the colors to a negative); Black and white (Removes the color); Tint (Colors the area with the color below); Brighten (Makes the area lighter or glowing); Darken (Makes the area darker); Outline (Turns the area into a line drawing); Hide, see through (Makes the area see through, so what is behind shows); Solid color (Covers the area with the color below, like a censor bar. A see-through color lets the picture show); Dither (Few colours with a dot pattern, like old computer screens. More amount, bigger dots and fewer colours); Oil Slick (Rainbow colours that swirl like oil on water or a soap bubble, and slowly move); Smear (Drags the picture sideways into streaks, like a smudged wet painting. More amount, longer streaks); Voxels (Chunky blocks with a light top-left edge and dark bottom-right edge, so they look like little cubes. More amount, bigger blocks). Starts as Off.
- **D amount** _(advanced)_: Starts at 1. Goes from 0 to 1.
- **D color** _(advanced)_: A color, starting at #ff7326.
- **Give effects** _(advanced)_: How regions are shared out between the effects that are in use. Effects that are not in use are skipped. Choices: All regions get A (Every region gets effect A. Example: pixelate everything that moves); Take turns by region (Regions take turns A, B, C, D in the order they appeared. Example: every other object is blurred); By size, largest first (The biggest region gets A, the next B, and so on. Example: blur the biggest, pixelate the rest); Left to right (The region furthest left gets A, the next B, and so on); Top to bottom (The region highest up gets A, the next B, and so on); By label or id (You type which labels or ids get each effect. Example: A gets "person", B gets "car"); Random per region (Each region gets a random effect that stays the same for that region. Change Seed to reshuffle). Starts as All regions get A.
- **Effect A gets** _(advanced)_: Labels or ids, comma separated, e.g. "person, 12". A word matches any label that contains it. Text.
- **Effect B gets** _(advanced)_: Labels or ids, comma separated, e.g. "person, 12". A word matches any label that contains it. Text.
- **Effect C gets** _(advanced)_: Labels or ids, comma separated, e.g. "person, 12". A word matches any label that contains it. Text.
- **Effect D gets** _(advanced)_: Labels or ids, comma separated, e.g. "person, 12". A word matches any label that contains it. Text.
- **Seed** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Cut to**: What each effect is cut to: the real outline of the thing, or its box. Choices: Automatic (Follows the real outline of each thing when the regions have one (Blob Tracker and Regions From Mask make them), otherwise the box); Box (Always the box, shaped by the Shape setting below); Object shape (Follows the outline of each thing. A region with no outline still uses its box). Starts as Automatic.
- **Shape edge** _(advanced)_: Softens the edge of an outline. 0 is as crisp as the screen allows. Starts at 0 pixels. Goes from 0 to 40.
- **Box shape**: The shape used for things that have no outline of their own (and for all of them when Cut to is Box). Choices: Box; Rounded box; Ellipse. Starts as Box.
- **Roundness** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Grow**: Makes every region bigger (or smaller when negative), in percent of its own size on each side. Starts at 0. Goes from -90 to 300.
- **Feather**: Softens the edge, centered on the box edge. Starts at 0 pixels. Goes from 0 to 300.
- **Invert**: The effect shows everywhere EXCEPT inside the regions. Only Effect A (or the first one in use) is used. A switch, off to start with.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Regions (boxes)](../wires/regions.md) _(needed)_: Areas found in the picture (such as faces or objects), each with a box.
- [Effect A picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Effect B picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Effect C picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Effect D picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Shape mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Area](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Detect Motion](detect-motion.md)
- [Blob Tracker](detect-blobs.md)
- [Tracker](track.md)
- [Region Overlay](region-overlay.md)

## See it working

These templates use it. Open one and press play.

- **Different effects on tracked regions** (template): Finds bright spots in your clip, follows them, and gives each one its own look: pixelated, inverted, and so on. Change Give effects to share them out another way.
- **Every thing its own look** (template): Colorful shapes drift across a dark picture and every one gets its own effect and a name tag, even as it moves. Swap the shapes for a camera or video to do it to real things.
