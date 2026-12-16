# Rearrange Pixels

_Transform_

Moves the pixels of one picture so that they form a different picture, and shows them flying there.

## How to use

1. Add the node: an example plays at once over the project loop. Press play to watch the pixels fly.
2. Wire your own picture into "Pixels from" (the colours you want to use) and another into "Make this picture" (what it should turn into). A video works too: the layout is worked out once, then the video plays through it.
3. Detail sets how fine the pixels are (more is sharper but slower). Stay near home makes it a gentle change (high) or a wild one (low). Speed curve sets how the move speeds up and slows down: pick one, or choose Draw my own and drag the curve.
4. Under Advanced settings: Bounce 0 makes the pixels glide straight in, 1 brings the swinging back. Path changes how they travel, and With video picks how a moving picture is handled.

## In more detail

Turns one picture into another by moving its pixels around: every pixel of the first picture flies to a new spot so that, all together, they make the second picture. The colours stay the first picture's own. With nothing wired it plays an example so you can see it at once. Idea from Spu7Nix's open-source pixel rearranging app (MIT), see Credits.

## Settings

- **Play**: Once over the loop: the pixels sit still for a moment, fly across, and sit still again, once per loop. Back and forth: there and back again. By the slider: you set How far along yourself (or wire it). Choices: Once over the loop; Back and forth; By the slider. Starts as Once over the loop.
- **How far along**: 0 = the first picture, 1 = the second. Used when Play is set to the slider. Starts at 0.5. Goes from 0 to 1.
- **Detail**: How many pixels the picture is made of along its side: 96 means about 96 x 96. More is finer and slower to work out (once per pair of pictures). Starts at 96. Goes from 32 to 256, whole numbers only.
- **Stay near home**: 0: pixels go anywhere to match the new picture best. 1: they mostly stay close to where they began, so the change is subtle. Starts at 0.3. Goes from 0 to 1.
- **Speed curve**: How the speed changes over the move. Smooth starts and ends gently. Even speed never changes. Slow start and Slow end ease in or out on one side only. Draw my own lets you shape it with a curve. Choices: Smooth; Even speed; Slow start; Slow end; Draw my own. Starts as Smooth.
- **Curve**: Left = start, right = end. Up = further along. Going above the top line makes pixels shoot past and come back. A curve you draw over the length of the loop.
- **Path** _(advanced)_: The way the pixels travel. Crowd: pixels push past each other like people in a crowd and settle into place. Straight: straight lines. Swirl: round the middle. Arc: in curves. Choices: Crowd; Straight; Swirl; Arc. Starts as Crowd.
- **Pushing** _(advanced)_: How hard pixels shove each other out of the way in a crowd. 0 = they slide through each other; more = they jostle and flow round. Starts at 0.5. Goes from 0 to 1.
- **Bounce** _(advanced)_: 0: pixels glide into place without swinging past. 1: they swing past their spot and back a few times before they settle (the old look). Starts at 0. Goes from 0 to 1.
- **With video** _(advanced)_: Only matters when a picture moves (a video, a camera). Match once: works out where each pixel goes from one frame, then the video plays through that layout, so it is fast and the pixels flow smoothly. Match every frame: works it out again on every frame (slow, pixels jump; only for exports). Choices: Match once; Match every frame. Starts as Match once.
- **Match at frame** _(advanced)_: Which frame of the video the layout is worked out from. Starts at 0. At least 0.
- **Staggered start** _(advanced)_: Some pixels leave earlier than others. 0 = all together; more = a longer ripple. Starts at 0. Goes from 0 to 1.
- **Who leaves first** _(advanced)_: With Staggered start: the pixels with the longest trip leave first, or it is random. Choices: Longest trip first; Random. Starts as Longest trip first.
- **New picture tint** _(advanced)_: 0 = a true rearrangement, the colours stay the first picture's. Up to 1 = they also turn into the new picture's colours as they arrive. Starts at 0. Goes from 0 to 1.
- **Pixels look like** _(advanced)_: Cells, no gaps: the whole picture is always covered. Squares: plain squares of one cell over the background colour, so gaps show while they fly. Choices: Cells, no gaps; Squares. Starts as Cells, no gaps.
- **Background** _(advanced)_: Behind the squares, and under any see-through part of the pictures. A color, starting at #000000.
- **Give points** _(advanced)_: Adds a Points output, one point per pixel, so you can wire it into Simulate Points or Draw Points. A switch, off to start with.

## Wires in

- [Pixels from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Make this picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Picture](../wires/image.md): A picture (one frame of a picture or video).
- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Connect next

- [To Points](to-points.md)
- [Draw Points](draw-points.md)
- [Simulate Points](simulate-points.md)

## See it working

These templates use it. Open one and press play.

- **Turn one picture into another** (template): The pixels of a rainbow picture fly across and rearrange themselves into a gold star on a dark sky. Swap either picture for your own.
