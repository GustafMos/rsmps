# Infinite Zoom

_Transform_

Puts smaller copies of the picture inside the picture, over and over. With a delay each copy shows an earlier moment, so a moving picture leaves a stack of its past behind it.

## How to use

1. Wire a picture in. For a sound waterfall use an Oscilloscope with a see-through background.
2. Set Copy scale a little under 1 and move Next center above the middle, so each copy sits further back and higher up.
3. Turn Delay per level up to 1 or 2 so each copy shows an earlier moment.
4. Raise Levels shown for a taller stack, and Fade per level to let the old lines sink into the dark.

## Needs to be wired

- **Image** _(needed)_: The picture to repeat. For the waterfall, an Oscilloscope with its background made see-through.

## In more detail

The picture contains a smaller copy of itself, which contains a smaller copy, forever, and the camera falls in (the Droste effect). Put the center on a hole of your logo, set how small each copy is, and let it fall; every level can take the next color of a palette. Loops seamlessly when it travels a whole number of levels.

## Settings

- **Next center**: Position of the nested copy’s middle, as a fraction of the picture. Put it on a hole or counter of your logo. Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1). Each goes from -1 to 2.
- **Copy scale**: Fraction of the one before. A clean tunnel needs the copy to fit inside its hole. 1 = same size, only shifted: a flat stack. A little under 1 = the stack recedes in perspective. Starts at 0.35. Goes from 0.02 to 1.
- **Turn per level**: Each nested copy is turned by this much (clockwise). Starts at 0 degrees. Goes from -180 to 180.
- **Levels shown**: How many nested copies are visible. More only costs time where the copies are still large and see-through. Starts at 8. Goes from 0 to 64, whole numbers only.
- **Delay per level**: Each copy shows the picture from this many frames earlier than the one in front, so a moving picture leaves a receding trail of its past. 0 = all copies show the same moment. At most 64 frames back in total, so a tall stack with a big delay is cut down. Starts at 0. Goes from 0 to 30, whole numbers only.
- **Zoom speed**: Levels traveled per loop (whole) or per second; 0 = still. Positive falls in. Starts at 0 cycles per loop, or per second (the unit button). Goes from -8 to 8, whole numbers only.
- **Spiral twist**: Twists the picture continuously with depth (log-polar). 1 = a full extra turn per level. Starts at 0. Goes from -4 to 4.
- **Outer dissolve**: How much of a level’s travel the outermost copy takes to dissolve as it leaves the frame (keeps the loop clean for any picture). Starts at 0.25. Goes from 0.02 to 1.
- **Fade per level**: Share of opacity lost at each level of depth. Starts at 0. Goes from 0 to 0.9.
- **Recolor each level**: Choices: Off; Fill next color; Tint next color. Starts as Off.
- **Enlarging** _(advanced)_: Copies grow by fractional amounts while falling, so Smooth is the default; Sharp keeps pixel art square. Choices: Smooth; Sharp. Starts as Smooth.
- **Level colors** _(advanced)_: Level 1 takes the first color, level 2 the second, and so on, round and round. A list of colors (2 to start with).
- **Colors attached** _(advanced)_: On: a copy keeps its color as it grows. With Loop on the colors are closed for you, whatever the levels per loop and the palette length (see Close colors). Off: colors belong to the depth on screen, so they flow and always loop. A switch, on to start with.
- **Close colors** _(advanced)_: How attached colors loop when the levels per loop is not a multiple of the palette length (or the hue step does not come round). Drift lets the colors cycle slowly while falling. Snap travel rounds the levels per loop to a multiple of the palette. Stretch palette changes the color step per level. Only with Loop on. Choices: Drift; Snap travel; Stretch palette. Starts as Drift.
- **Hue step** _(advanced)_: Hue shift per level. Starts at 0 degrees. Goes from -180 to 180.
- **Live delay** _(advanced)_: On a live source: By pictures counts drawn pictures, so the delay grows when the computer is slow. By the clock keeps the delay the same in seconds and gets choppier instead. Choices: By pictures; By the clock. Starts as By pictures.
- **Red**: A switch, on to start with.
- **Green**: A switch, on to start with.
- **Blue**: A switch, on to start with.
- **Alpha**: A switch, on to start with.
- **Brightness from**: 0 to 1 = everything. 0 to 0.3 = only the shadows. 0.7 to 1 = only the highlights. Starts at 0. Goes from 0 to 1.
- **Brightness to**: 0 to 1 = everything. 0 to 0.3 = only the shadows. Starts at 1. Goes from 0 to 1.
- **Softness**: How gently the edge of the brightness range fades. Starts at 0.05. Goes from 0 to 0.5.
- **Invert**: Flip what is affected: the brightness range and the mask. A switch, off to start with.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Inner picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Oscilloscope](oscilloscope.md)
- [Echo](echo.md)
- [Feedback](feedback.md)

## See it working

These templates use it. Open one and press play.

- **Logo fall with Infinite Zoom** (template): A letter that keeps falling into its own hole. Type another letter, or put a logo with a hole in it in place of the text.
- **Scope Waterfall** (template): A glowing sound line with its past stacked behind it, like a ridge-line album cover. Swap the Oscillator for your sound.
