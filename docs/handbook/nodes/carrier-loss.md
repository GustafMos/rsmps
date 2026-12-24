# Carrier Loss

_Filter_

Shows the picture as a broken video signal: vertical streaks, leaking blue light and torn lines.

## How to use

1. Wire a picture into Image. A face or shape with soft shading on a dark background works best.
2. Raise Damage and Vertical Smear for longer streaks, Blue Bleed for more glow.
3. With moving footage, Motion Trail sets how late the colours arrive.
4. Set Changes per second to 0 to hold the damage still.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Shows the picture as a broken video signal: colours drag up and down into streaks, blue light leaks over the dark, half tones shred and lines tear, while light areas stay clean. Things that move leave late coloured edges.

## Settings

- **Damage**: How badly the signal breaks up. Starts at 1. Goes from 0 to 2.
- **Vertical Smear**: How far colours are dragged up and down. Starts at 6. Goes from 0 to 30.
- **Blue Bleed**: How much blue light leaks over the dark. Starts at 1. Goes from 0 to 2.
- **Motion Trail**: For moving pictures: how many frames late the colours arrive. 0 turns it off. Starts at 3. Goes from 0 to 12, whole numbers only.
- **Torn Lines**: Sideways breaks across the picture. Starts at 0.5. Goes from 0 to 1.
- **Source Color**: How much of the picture's own colour is kept. Starts at 0.3. Goes from 0 to 1.
- **Shadow Color**: The colour of the dark parts. A color, starting at #1f1c30.
- **Light Color**: The colour of the light parts. A color, starting at #f2d1d4.
- **Signal Lines** _(advanced)_: Detail of the signal, counted on the short side. Fewer lines = coarser damage. Starts at 360. Goes from 120 to 1080, whole numbers only.
- **Generations** _(advanced)_: How many times the picture is copied. More costs more time. Starts at 9. Goes from 1 to 20, whole numbers only.
- **Changes per second** _(advanced)_: How often the damage changes. 0 = it stands still. It repeats with the loop. Starts at 15. Goes from 0 to 60.
- **Seed** _(advanced)_: Starts at 3. Goes from 0 to 9999, whole numbers only.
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
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Generation Loss](generation-loss.md)
- [Analog Video](analog-video.md)
- [PAL Decode](pal-decode.md)
- [RGB Delay](rgb-delay.md)

## See it working

These templates use it. Open one and press play.

- **Broken Broadcast** (template): A head in side light and drifting smoke, seen as a failing video signal: streaks, leaking blue light and torn lines. Loops exactly. Swap the made head for your own portrait.
