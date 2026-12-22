# Morph / Transition (timed)

_Filter_

Morph / Transition that times itself over the project loop: A, then the change from A to B, then B. Tick "Come back to A" and it plays back again so the loop repeats seamlessly.

## How to use

1. Wire a picture into A (from) and a picture into B (to).
2. You can also wire a picture into Map and a mask into Mask (optional).
3. Change Style, Softness and Pattern size in the panel until it looks right. Softness: Width of the soft edge between the two pictures.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **A (from)** _(needed)_: Wire a picture here.
- **B (to)** _(needed)_: Wire a picture here.

## In more detail

Morph / Transition that times itself over the project loop: A, then the change from A to B, then B. Tick "Come back to A" and it plays back again so the loop repeats seamlessly. It animates by design; use Morph / Transition with your own Progress number for full control.

## Settings

- **Style**: Choices: Blend · Crossfade; Blend · Flash white; Blend · Dip to color; Dither · Ordered 2×2; Dither · Ordered 4×4; Dither · Ordered 8×8; Dither · Blue noise; Dither · Diffusion; Dither · Random pixels; Dither · Halftone; Dither · Scan lines; Dither · Mosaic flip; Dither · Pixelate; Dither · Palette; Wipe · Luma; Wipe · Iris; Wipe · Clock; Wipe · Linear; Wipe · Cloudy noise; Wipe · Burn; Wipe · Ripple; Warp · Cross zoom; Warp · Melt; Warp · Liquid; Warp · Push / slide; Warp · Spin; Glitch · Block smear; Glitch · Streak wipe; Glitch · Glitch cut; Glitch · RGB split fade; Glitch · TV roll. Starts as Dither · Ordered 4×4.
- **Softness**: Width of the soft edge between the two pictures. Starts at 0.15. Goes from 0 to 1.
- **Pattern size**: Size of the dither cells, blocks, dots, lines or noise features. Starts at 24 pixels. Goes from 1 to 400.
- **Direction**: Wipe, push and melt direction (0 = towards the right). Starts at 0 degrees. Goes from -180 to 180.
- **Strength**: How strong the warping, glow or glitch is. Starts at 0.5. Goes from 0 to 1.
- **Seed** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Center** _(advanced)_: Where iris, clock, ripple, zoom and spin start. Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1).
- **Edge / dip color**: Burn glow, flash tint and the color to dip through. Less opacity makes the glow or dip weaker. Wire a picture to color the glow pixel by pixel. A color, starting at #ff8c1a.
- **Luma from** _(advanced)_: Where the brightness is taken from. Choices: Picture A; Picture B; The Map input. Starts as Picture A.
- **Reverse the order** _(advanced)_: Swap which parts change first (dark/bright, inside/outside, start/end). A switch, off to start with.
- **Fit B to A** _(advanced)_: Choices: Fill; Stretch. Starts as Fill.
- **Start**: Position in the loop where the change begins. Before this you see A. Starts at 0.25 of the picture size (0 to 1). Goes from 0 to 1.
- **Duration**: Share of the loop the change lasts. Starts at 0.25 of the picture size (0 to 1). Goes from 0.005 to 1.
- **Easing**: Choices: Even; Smooth; Ease in; Ease out. Starts as Smooth.
- **Back to A**: After holding B, the change plays again in reverse. Off: B stays until the loop restarts with a jump back to A. A switch, on to start with.
- **Hold B for** _(advanced)_: Starts at 0.15 of the picture size (0 to 1). Goes from 0 to 1.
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

- [A (from)](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [B (to)](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Style Melt](style-melt.md)
- [AI Style Transfer](style-transfer-ai.md)
