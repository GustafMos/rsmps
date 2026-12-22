# CRT Display

_Stylize_

A physically motivated cathode-ray-tube emulation in linear light, built for pixel art: every picture row becomes one scan line locked to the art pixels, the beam blends dithering into.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Look and Scan lines in the panel until it looks right.
4. Press play to see the tube move (Movement), and wire Image into Output to keep the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

A physically motivated cathode-ray-tube emulation in linear light, built for pixel art: every picture row becomes one scan line locked to the art pixels, the beam blends dithering into gradients, and a phosphor mask, glow, curved glass, convergence error and more complete the tube. Enlarge pixel art here (Output size) so the mask has room to appear.

## Settings

- **Look**: A preset overrides the controls it lists (lines, mask, glow, curvature, color, noise). Choose Custom to use every control below as set. Choices: Custom; Arcade monitor; Consumer TV; Trinitron / PVM; Old portable TV; Green terminal; Clean LCD. Starts as Custom.
- **Output size** _(advanced)_: The phosphor mask is finer than a pixel of pixel art, so the picture must be enlarged first. Auto enlarges small images by a whole number so the result is about 1000 px tall; "Same" keeps the input size. Choices: Same as input; Auto; ×2; ×3; ×4; ×6; ×8. Starts as Auto.
- **Picture lines** _(advanced)_: 0 = auto: the picture height when it is 600 or less, otherwise 240. Each picture line becomes one scan line. Starts at 0. Goes from 0 to 4096, whole numbers only.
- **Blend dither** _(advanced)_: Horizontal beam softness. Higher blends checkerboard dither into smooth gradients like a real tube. Starts at 0.35. Goes from 0 to 1.
- **Color bleed** _(advanced)_: Red and blue smear wider than green. Starts at 0.2. Goes from 0 to 2.
- **Phosphor** _(advanced)_: Choices: Color; Green monochrome; Amber monochrome; White monochrome. Starts as Color.
- **Scan lines**: Starts at 0.8. Goes from 0 to 1.
- **Beam width** _(advanced)_: Width of a dark line, in line spacings. Starts at 0.2. Goes from 0.1 to 0.8.
- **Beam bloom** _(advanced)_: Bright lines get fatter and fill the gaps. Starts at 0.15. Goes from 0 to 0.6.
- **Interlace flicker** _(advanced)_: Alternate lines dim on alternate frames. Animates; off by default. Starts at 0. Goes from 0 to 1.
- **Movement**: Life in the tube: a rolling refresh, flicker, unsteady lines and signal grain. 0 = a still screen. The Clean LCD look has none: an LCD has no beam. Starts at 0.5. Goes from 0 to 1.
- **Refresh roll**: A soft bright band running down the screen. 0 = off; the shake, flicker and grain stay. Starts at 0.2. Goes from 0 to 1.
- **Roll speed** _(advanced)_: How often the band crosses the screen. Starts at 3 cycles per loop, or per second (the unit button). Goes from 1 to 24, whole numbers only.
- **Flicker** _(advanced)_: Small changes of brightness from frame to frame. Starts at 0.5. Goes from 0 to 1.
- **Line jitter**: How much the lines shake. Above about 0.6 the set starts to misbehave: glitches come and go. Starts at 0.5. Goes from 0 to 1.
- **Horizontal tear** _(advanced)_: Bands of lines jump sideways now and then. 0 = only what Line jitter brings. Starts at 0. Goes from 0 to 1.
- **Flagging** _(advanced)_: The top of the picture bends and wobbles. 0 = only what Line jitter brings. Starts at 0. Goes from 0 to 1.
- **Vertical hold** _(advanced)_: The set loses its lock: the picture rolls round past a black bar, then catches again. 0 = only what Line jitter brings. Starts at 0. Goes from 0 to 1.
- **Color slip** _(advanced)_: Red and blue jump apart now and then. 0 = only what Line jitter brings. Starts at 0. Goes from 0 to 1.
- **Dropouts** _(advanced)_: Streaks of static on some lines. 0 = only what Line jitter brings. Starts at 0. Goes from 0 to 1.
- **Signal grain** _(advanced)_: Fine noise running along the lines. Starts at 0.5. Goes from 0 to 1.
- **Phosphor mask**: Choices: None; Aperture grille; Slot mask; Shadow mask; Fine. Starts as Aperture grille.
- **Mask pitch** _(advanced)_: Width of one red-green-blue triad, in source pixels (never narrower than 3 output pixels). 1 = one triad per art pixel. Starts at 0.5 pixels. Goes from 0.25 to 16.
- **Mask strength**: Starts at 0.6. Goes from 0 to 1.
- **Brightness comp** _(advanced)_: 1 = the mask does not darken the picture. Starts at 1. Goes from 0 to 1.
- **Glow**: Starts at 0.5. Goes from 0 to 2.
- **Glow size** _(advanced)_: Starts at 5 pixels. Goes from 0.5 to 80.
- **Halation** _(advanced)_: A faint wide reddish haze from glass scatter. Starts at 0.25. Goes from 0 to 1.
- **Glow quality** _(advanced)_: Fast blurs the glow at half size: much quicker, almost the same look. Precise blurs at full size. Choices: Fast; Precise. Starts as Fast.
- **Curved screen**: Off: a flat picture that fills the whole frame, with no curvature, rounded corners or dark edge cut out. Works with every preset; the rest of the look stays. A switch, on to start with.
- **Curvature X** _(advanced)_: Starts at 0.12. Goes from 0 to 1.
- **Curvature Y** _(advanced)_: Starts at 0.12. Goes from 0 to 1.
- **Overscan** _(advanced)_: Fraction of the picture hidden at the edges (negative shrinks the picture). Starts at 0 of the picture size (0 to 1). Goes from -0.2 to 0.3.
- **Corner radius** _(advanced)_: Starts at 0.05 of the picture size (0 to 1). Goes from 0 to 0.3.
- **Edge softness** _(advanced)_: Starts at 0.006 of the picture size (0 to 1). Goes from 0.001 to 0.05.
- **Bezel reflection** _(advanced)_: A faint mirror image of the picture edge on the bezel. Starts at 0. Goes from 0 to 1.
- **Black outside** _(advanced)_: Off = transparent outside the screen. A switch, on to start with.
- **Tube gamma** _(advanced)_: Starts at 2.4. Goes from 1.6 to 3.2.
- **Brightness**: Starts at 1.05. Goes from 0.25 to 3.
- **Contrast** _(advanced)_: Starts at 1. Goes from 0.5 to 1.6.
- **Saturation** _(advanced)_: Starts at 1.05. Goes from 0 to 2.
- **Color temp** _(advanced)_: 9300 is the bluish look of many consumer sets. Starts at 6500. Goes from 3000 to 12000.
- **Black level** _(advanced)_: A tube is never perfectly black. Starts at 0.01. Goes from 0 to 0.2.
- **Persistence**: Ghost of the previous frames. Each one costs a re-render of the input. Starts at 0. Goes from 0 to 3, whole numbers only.
- **Persistence decay** _(advanced)_: Starts at 0.55. Goes from 0 to 0.95.
- **Vignette**: Starts at 0.3. Goes from 0 to 1.
- **Glass glare** _(advanced)_: Starts at 0. Goes from 0 to 1.
- **Convergence error** _(advanced)_: Red and blue drift apart toward the edges. Starts at 0.6 pixels. Goes from 0 to 8.
- **Static noise** _(advanced)_: Changes every frame; off by default. Starts at 0. Goes from 0 to 1.
- **Hum bar** _(advanced)_: A dark band rolling up the screen. Starts at 0. Goes from 0 to 1.
- **Hum bar speed** _(advanced)_: Starts at 1 cycles per loop, or per second (the unit button). Goes from 1 to 8, whole numbers only.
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

- [CRT Basic](crt.md)
- [Scanlines](scanlines.md)
- [Analog Video](analog-video.md)

## See it working

These templates use it. Open one and press play.

- **Pixel art on a CRT** (template): Your pixel art or clip, cleaned and shown on a curved arcade monitor.
- **Oscilloscope Portrait** (template): A face drawn as glowing green wavy lines on a phosphor screen: bright parts wiggle more. Swap the made face for your own portrait.
