# Oscilloscope

_Generate_

Draws the sound you wire in as a glowing picture that moves with it, and gives the wave out as a thin strip other nodes can follow.

## How to use

1. Wire a sound (a clip, the microphone or a synth) into Sound. The picture starts moving at once.
2. Pick a Style: a line, a ring, pitch bars, a stereo trace, or a 3D landscape of the last moments.
3. Raise Input boost for a taller wave, and Glow for a brighter light. Auto level keeps quiet and loud sounds the same size.
4. To let another node follow the sound (for example the spiral's Edge wobble), wire Wave into it.

## Needs to be wired

- **Sound** _(needed)_: Wire the sound you want to see into Sound.

## In more detail

Draws a sound as a glowing picture: its wave, a ring, a stereo trace, pitch bars, or a 3D landscape of the last moments. Wire any sound in: a clip, the microphone, a synth.

## Settings

- **Input boost**: How big the picture is drawn. Starts at 6 dB. Goes from -24 to 48.
- **Auto level**: Turns a quiet sound up and a loud one down before Input boost, so a phone microphone draws as big a wave as a song. Off: a quiet sound draws a small wave. A switch, on to start with.
- **Style**: Stereo XY: left sound goes across, right sound goes up and down (a mono sound is a diagonal line). Bars: low pitches on the left, high on the right. Choices: Line; Filled; Mirrored; Dots; Ring; Stereo XY; Bars; Pitch ring; 3D waterfall; 3D stereo tunnel. Starts as Line.
- **Time shown ms**: How much sound fits across the screen. Short: single waves. Long: the outline of the sound. Starts at 25. Goes from 2 to 250.
- **Steady** _(advanced)_: Starts the picture where the wave crosses zero going up, so a held note stands still. A switch, on to start with.
- **Direction** _(advanced)_: Choices: Left to right; Top to bottom. Starts as Left to right.
- **Depth**: How far into the distance the past moments reach. Starts at 0.6. Goes from 0 to 1.
- **Trail length**: How many past moments stay visible, one per frame. The tunnel keeps at most 24. Starts at 16. Goes from 4 to 48, whole numbers only.
- **Tilt**: How high you look down on the waterfall. 0 is the usual view; higher spreads the lines out, lower squeezes them flat. Starts at 0 degrees. Goes from -40 to 40.
- **Turn**: Looks at the waterfall from the side: the far lines slide left (negative) or right (positive). Starts at 0 degrees. Goes from -40 to 40.
- **Turn speed** _(advanced)_: Degrees per second the tunnel slowly turns. Starts at 20 degrees. Goes from -180 to 180.
- **Thickness**: Starts at 3 pixels. Goes from 0.5 to 40.
- **Glow**: Starts at 0.6. Goes from 0 to 2.
- **Glow size** _(advanced)_: Starts at 14 pixels. Goes from 1 to 120.
- **Pixel size** _(advanced)_: Above 0 the picture is drawn in blocks, like a small low-resolution screen. Wire Pixelate's Pixel size in, or pick it under Same pixel size as..., to line up with other pixel effects. Starts at 0 pixels. Goes from 0 to 64.
- **Line color**: A color, starting at #d1e0ff.
- **Glow color** _(advanced)_: A color, starting at #4073ff.
- **Background**: See-through by default, so the scope lies over whatever is behind it. Raise its alpha for a solid background. A color, starting at #000000.

## Wires in

- [Sound](../wires/audio.md) _(optional)_: Sound.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Wave](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Infinite Zoom](infinite-zoom.md)
- [Echo](echo.md)
- [Feedback](feedback.md)

## See it working

These templates use it. Open one and press play.

- **Draw a spinning cube on an oscilloscope** (template): A cube turns its outlines into a sound that an oscilloscope draws. Press Play and turn the sound up. Swap the cube for any picture.
- **Scope Waterfall** (template): A glowing sound line with its past stacked behind it, like a ridge-line album cover. Swap the Oscillator for your sound.
- **Spiral that wobbles with the music** (template): A picture spiraling in and in, with the edge of every copy moving like the sound. Swap the Oscillator for your sound and the colored cells for your picture.
