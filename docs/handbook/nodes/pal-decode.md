# PAL Decode

_Stylize_

Makes the colour errors of a PAL analog TV: hues shift and every other line flips, giving the striped Hanover bars.

## How to use

1. Wire a picture into Image. The colours shift and bars appear right away.
2. Change Phase Error to tilt the hue further. 0 is a clean signal.
3. Turn Delay Line on to see the bars melt away, or off to bring them back.
4. Raise Chroma Bandwidth to smear the colour sideways. Open Advanced settings for line noise, Cross-Color and the line count.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Runs the picture through a PAL analog video decoder: the colour phase drifts and flips every other line, so hues shift and bands show up (Hanover bars), colour is smeared sideways, and a little brightness leaks into colour. Turn on Delay Line to see how a real PAL set hides the error.

## Settings

- **Phase Error**: How far the colour phase is off, in degrees. Even lines turn the hue one way and odd lines the other way. 0 is a clean signal. Starts at 20 degrees. Goes from -180 to 180.
- **Delay Line**: On: each line is averaged with the line above, so the hue errors cancel (colour gets a little weaker and softer up and down). Off: Hanover bars, a hue stripe on every other line. A switch, off to start with.
- **Chroma Bandwidth**: Colour has far less detail than brightness on an analog signal. Higher smears the colour sideways. Starts at 6 pixels. Goes from 0 to 40.
- **Line Noise** _(advanced)_: Random phase error that differs from line to line. Starts at 0. Goes from 0 to 1.
- **Cross-Color** _(advanced)_: Fine detail turns into false color and strong color leaves a fine dot pattern in the brightness. Starts at 0.1. Goes from 0 to 1.
- **Lines** _(advanced)_: How many colour lines the picture is cut into top to bottom. 288 is one PAL field. Starts at 288. Goes from 16 to 1080, whole numbers only.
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

- [Analog Video](analog-video.md)
- [Chroma Smear](chroma-smear.md)
- [CRT Display](crt-display.md)
- [Carrier Loss](carrier-loss.md)

## See it working

These templates use it. Open one and press play.

- **Tape Decay Loop** (template): A moving picture copied again and again, then played on a worn analog tape with wrong colors. Loops exactly. Swap in your own video.
