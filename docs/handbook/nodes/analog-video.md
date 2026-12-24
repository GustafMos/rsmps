# Analog Video

_Stylize_

Degrades the picture the way an analogue video signal would, before it reaches the screen: color bleed, ringing, composite rainbow and dot crawl, ghosting, line jitter, tracking noise.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Look, Animate and Composite in the panel until it looks right. Look: A preset overrides the controls it lists. Choose Custom to use every control below as set.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Degrades the picture the way an analogue video signal would, before it reaches the screen: color bleed, ringing, composite rainbow and dot crawl, ghosting, line jitter, tracking noise, tape dropouts and more. Feed the result into CRT Display.

## Settings

- **Look**: A preset overrides the controls it lists. Choose Custom to use every control below as set. Choices: Custom; Composite; RF; VHS; Worn VHS; Broadcast clean. Starts as Custom.
- **Animate**: Off = one frozen frame of noise and jitter. On = changes every frame and loops with the project. A switch, off to start with.
- **Composite**: Rainbow fringes on fine patterns and dither, like an NTSC console. Starts at 0.6. Goes from 0 to 1.
- **Subcarrier period** _(advanced)_: Pixels per color-carrier cycle. Closer to 2 turns a one-pixel checkerboard into solid color. Starts at 2.4 pixels. Goes from 1.5 to 8.
- **Dot crawl** _(advanced)_: The carrier pattern flips every frame (needs Animate). A switch, off to start with.
- **Color blur**: Starts at 2 pixels. Goes from 0 to 40.
- **Color delay** _(advanced)_: Color arrives late and smears to the right. Starts at 0.8 pixels. Goes from -30 to 30.
- **Brightness blur** _(advanced)_: Starts at 0.4 pixels. Goes from 0 to 12.
- **Ringing / halos** _(advanced)_: Starts at 0.2. Goes from 0 to 1.5.
- **Ringing width** _(advanced)_: Starts at 1.5 pixels. Goes from 0.5 to 8.
- **Ghosting**: A faint delayed copy of the picture. Starts at 0. Goes from 0 to 1.
- **Ghost offset** _(advanced)_: Starts at 12 pixels. Goes from -200 to 200.
- **Noise**: Starts at 0. Goes from 0 to 1.
- **Color noise** _(advanced)_: Starts at 0. Goes from 0 to 1.
- **Line jitter**: Starts at 0 pixels. Goes from 0 to 20.
- **Line wobble**: Starts at 0 pixels. Goes from 0 to 40.
- **Wobble drift** _(advanced)_: 0 = the wobble stands still. Starts at 0 cycles per loop, or per second (the unit button). Goes from 0 to 16, whole numbers only.
- **Tracking noise** _(advanced)_: Starts at 0. Goes from 0 to 1.
- **Band position** _(advanced)_: Starts at 0.8 of the picture size (0 to 1). Goes from 0 to 1.
- **Band rolls** _(advanced)_: Starts at 0 cycles per loop, or per second (the unit button). Goes from 0 to 8, whole numbers only.
- **Head switch** _(advanced)_: The ragged strip at the bottom of VHS pictures. Starts at 0. Goes from 0 to 1.
- **Amount**: Density of the specks below: the bright horizontal flecks of a worn tape. All the controls in this group edit them. Starts at 0. Goes from 0 to 1.
- **Shape** _(advanced)_: Streak = horizontal dropout with a decaying tail. Scratch = long vertical hair, like film. Choices: Streak; Dash; Dot; Block; Scratch. Starts as Streak.
- **Burstiness** _(advanced)_: 0 = evenly scattered. 1 = a few clusters and bad frames, empty elsewhere. Starts at 0.55. Goes from 0 to 1.
- **Where** _(advanced)_: Real dropouts concentrate in bands instead of covering the picture evenly. Choices: Uniform; Bottom band; Rolling band. Starts as Rolling band.
- **Band position** _(advanced)_: Starts at 0.7 of the picture size (0 to 1). Goes from 0 to 1.
- **Band width** _(advanced)_: Starts at 0.22 of the picture size (0 to 1). Goes from 0.03 to 0.5.
- **Band rolls** _(advanced)_: Needs Animate. 0 = the band stands still. Starts at 1 cycles per loop, or per second (the unit button). Goes from -8 to 8, whole numbers only.
- **Length min** _(advanced)_: Lengths are long-tailed: most specks are near the minimum, a few reach the maximum. Starts at 10 pixels. Goes from 1 to 400.
- **Length max** _(advanced)_: Starts at 260 pixels. Goes from 1 to 1500.
- **Thickness** _(advanced)_: A scan line is 2 pixels at the project size. Dots grow in every direction. Starts at 1.5. Goes from 0.25 to 6.
- **Tail falloff** _(advanced)_: Streak only. 0 = the tail fades slowly over its whole length, 1 = the head is a bright dot with a short fade. Starts at 0.3. Goes from 0 to 1.
- **Softness** _(advanced)_: 0 = hard pixel edges. Starts at 0.35. Goes from 0 to 1.
- **Color mode** _(advanced)_: Choices: Picture, brightened; White; Black; Custom color; Random of two. Starts as Picture, brightened.
- **Color** _(advanced)_: A color, starting at #fff2d9.
- **Second color** _(advanced)_: A color, starting at #8cccff.
- **Brightening** _(advanced)_: How far the picture color is pushed to white. Starts at 0.8. Goes from 0 to 1.
- **Dark share** _(advanced)_: Fraction of specks that drop to black instead (From the picture / White only). Starts at 0.1. Goes from 0 to 1.
- **Opacity** _(advanced)_: Starts at 0.95. Goes from 0 to 1.
- **Blend** _(advanced)_: Choices: Replace; Add; Screen. Starts as Replace.
- **Color loss** _(advanced)_: How much of the picture color under a speck is lost. Starts at 0.7. Goes from 0 to 1.
- **Change every N** _(advanced)_: Needs Animate. 0 = one fixed pattern. Starts at 2. Goes from 0 to 24, whole numbers only.
- **Drift X** _(advanced)_: Picture widths per loop (whole) or per second. Combine with 0 flicker for specks that travel. Starts at 0 cycles per loop, or per second (the unit button). Goes from -8 to 8, whole numbers only.
- **Drift Y** _(advanced)_: Starts at 0 cycles per loop, or per second (the unit button). Goes from -8 to 8, whole numbers only.
- **Specks seed** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Tape wrinkle** _(advanced)_: The bottom edge bends sideways. Starts at 0. Goes from 0 to 1.
- **Tearing**: Starts at 0. Goes from 0 to 1.
- **Tear position** _(advanced)_: Starts at 0.35 of the picture size (0 to 1). Goes from 0 to 1.
- **Hold offset** _(advanced)_: Starts at 0 of the picture size (0 to 1). Goes from 0 to 1.
- **Vertical roll** _(advanced)_: Rolls per loop (whole) or per second. 0 = steady picture. Starts at 0 cycles per loop, or per second (the unit button). Goes from 0 to 8, whole numbers only.
- **Seed** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.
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

- [Dust & Scratches](specks.md)
- [Chroma Smear](chroma-smear.md)
- [Film Gauge](film-gauge.md)
- [Carrier Loss](carrier-loss.md)

## See it working

These templates use it. Open one and press play.

- **Tape Decay Loop** (template): A moving picture copied again and again, then played on a worn analog tape with wrong colors. Loops exactly. Swap in your own video.
- **VHS look** (template): A test card through tape wobble, color bleed, scanlines and grain. Put your clip in front of the analog node to use it.
