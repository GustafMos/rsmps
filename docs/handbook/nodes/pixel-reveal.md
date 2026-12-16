# Pixel Reveal

_Filter_

Makes a picture appear (or vanish) as a staircase of blocks, half-dissolved into checker dither and dots. Transparent where nothing shows.

## How to use

1. Wire your picture into Image. It starts playing right away: it reveals over the project loop.
2. Play chooses In, Out, In then out or Out then in. Pick By hand to control it with the Amount slider or a wire.
3. Direction sets where it starts. Pixel size sets how chunky it is. Wire Pixelate's Pixel size into Pixel size to match.
4. Lay it over anything: put it above another picture in a Merge or Stack.

## Needs to be wired

- **Image** _(needed)_: Wire the picture that should be revealed.

## In more detail

Reveals a picture as a staircase of blocks of mixed sizes, half-dissolved into dither patterns along the edge, with clusters of square dots around the border. Everything not revealed is transparent, so it lays over other things. Plays by itself: In, Out, In then out, or by hand with Amount.

## Settings

- **Amount**: How much of the picture is shown. Used when Play is By hand; wire a number or keyframes here. Starts at 0.5. Goes from 0 to 1.
- **Play**: Choices: By hand (You set it: Amount 0 is nothing, 1 is the whole picture); In (The picture appears over the project loop, then holds); Out (The picture starts shown and dissolves away); In then out (Appears in the first half, goes away in the second); Out then in (Goes away first, then comes back). Starts as In.
- **Direction**: Choices: From left; From right; From top; From bottom; From top left; From top right; From bottom left; From bottom right; From center; To center; Random. Starts as From top left.
- **Pixel size**: The size of one art pixel. Every block, dither check and dot is made of whole art pixels on a grid from the top left. Wire the Pixel size of Pixelate here to match. Starts at 12 pixels. Goes from 1 to 100.
- **Largest block**: The biggest block, counted in art pixels. Mixed sizes split it in halves. Starts at 6. Goes from 1 to 64, whole numbers only.
- **Repeats** _(advanced)_: How many times it plays per loop. With Loop on this snaps to a whole number. Starts at 1. Goes from 0.1 to 12.
- **Hold** _(advanced)_: Share of each play spent resting at the end. Starts at 0.2. Goes from 0 to 0.8.
- **Mixed sizes** _(advanced)_: 0 = one regular grid of blocks. Higher = more big blocks split into smaller ones. Starts at 0.8. Goes from 0 to 1.
- **Raggedness** _(advanced)_: How far the staircase edge strays from a straight front. Starts at 0.5. Goes from 0 to 1.
- **Seed** _(advanced)_: Another seed gives another arrangement of blocks and dots. Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Style**: Choices: Dither checks (Blocks on the edge first show black and white checks, lines or dots); Picture dither (The picture itself shows through a dither, so it stays see-through between the dots); Fade (Each block fades in on its own); None, hard blocks (Blocks pop in whole). Starts as Dither checks.
- **Width** _(advanced)_: How wide the half-dissolved band is, counted in blocks. Starts at 1.5. Goes from 0.5 to 20.
- **Dark check** _(advanced)_: A color, starting at #000000.
- **Light check** _(advanced)_: A color, starting at #ffffff.
- **Dots**: Clusters of small square dots around the picture. A switch, on to start with.
- **Dot amount** _(advanced)_: Starts at 0.8. Goes from 0 to 1.
- **Dot size** _(advanced)_: Width of a dot in art pixels. Dots sit two dot widths apart. Starts at 1. Goes from 1 to 4, whole numbers only.
- **Dot color** _(advanced)_: A color, starting at #ffffff.
- **Past the edge** _(advanced)_: How far outside the picture clusters may sit. Needs room: see Margin. Starts at 28 pixels. Goes from 0 to 300.
- **Margin**: Shrinks the picture inside the frame so dots can sit outside it. Only used while Dots are on. Starts at 0 percent. Goes from 0 to 30.
- **Keep at the end** _(advanced)_: On: the dots stay when the picture is fully shown. Off: they go with the edge. A switch, on to start with.
- **Mosaic**: 0 = the plain picture. Higher = the shown picture is averaged inside each art pixel. Starts at 0.6. Goes from 0 to 1.
- **Crosshatch**: Fine diagonal lines over the picture. 0 = none. Starts at 0.3. Goes from 0 to 1.
- **Background**: Choices: Transparent; A color. Starts as Transparent.
- **Color** _(advanced)_: A color, starting at #0a0d17.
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
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Pixelate](pixelate.md)
- [Morph / Transition](transition.md)
- [Dither](dither.md)
- [Merge](merge.md)

## See it working

These templates use it. Open one and press play.

- **Pixel Reveal** (template): Your picture appears as a staircase of blocks, half-dissolved into checks and dots, over a dark background. Plays by itself.
