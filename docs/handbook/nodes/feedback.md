# Feedback

_Time_

Endless video feedback: every frame is laid over a zoomed, turned, shifted, recolored and softened copy of the previous result, so trails spiral into tunnels.

## How to use

1. Wire a picture into Image. You can also wire a picture into Warp (optional).
2. Change Memory, Gain and Zoom per frame in the panel until it looks right. Turn on Live trail to smear what you do while it plays, like a video mixer.
3. Use the Image output: wire it into the next effect, or into Output to see the result.
4. To let the trail pass through effects, press Loop through an effect on the Do more page. It wires Last result through a Blur and back into Feedback. Swap the Blur for any chain of effects.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Endless video feedback: every frame is laid over a zoomed, turned, shifted, recolored and softened copy of the previous result, so trails spiral into tunnels. Memory is a bounded number of frames, so any frame renders the same in any order, and a looping project loops. For a fixed number of fading copies use Echo or Feedback Warp.

## Settings

- **Live trail**: Smears whatever happens while it plays: moving the picture by hand, changing settings. The trail is not rebuilt from the timeline, so a jump in time starts it fresh. A switch, off to start with.
- **Memory**: In frames. The trail remembers this many to twice this many frames. While you watch, a jump in time or a change shows a quick version of the trail; exports always use the exact trail. Starts at 24. Goes from 1 to 240, whole numbers only.
- **Gain**: How much of the previous result survives each frame. 1 never fades. Starts at 0.92. Goes from 0 to 1.
- **Zoom per frame**: Above 1 the trail grows outward, below 1 it sinks into a tunnel. Starts at 1.02. Goes from 0.8 to 1.25.
- **Turn per frame**: Starts at 0 degrees. Goes from -45 to 45.
- **Shift X per frame**: Starts at 0 pixels. Goes from -200 to 200.
- **Shift Y per frame**: Starts at 0 pixels. Goes from -200 to 200.
- **Pivot X**: Starts at 0.5 of the picture size (0 to 1). Goes from 0 to 1.
- **Pivot Y**: Starts at 0.5 of the picture size (0 to 1). Goes from 0 to 1.
- **Hue shift**: Per frame. Starts at 0 degrees. Goes from -180 to 180.
- **Blur per frame**: Starts at 0 pixels. Goes from 0 to 20.
- **Warp Mode**: What the Warp picture means. Picture: its red and green push the trail around (0.5 = no push). Motion Vectors: for the Flow output of Optical Flow, the trail is pushed along the motion in the picture. Choices: Picture; Motion Vectors. Starts as Picture.
- **Warp amount**: Used when an image is wired to Warp. Picture mode: how far its red and green push the trail around (0.5 = no push). Motion Vectors mode: 8 follows the measured motion exactly, more overshoots, less lags. Starts at 8 pixels. Goes from 0 to 100.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Warp](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Feedback](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Last result](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Echo](echo.md)
- [Time Displace](time-displace.md)
- [Frame Array](frame-array.md)

## See it working

These templates use it. Open one and press play.

- **Melting Sun** (template): A glowing sun drips and melts into a warm, fading trail. Loops exactly. Swap the sun for your own picture.
- **Feedback tunnel** (template): A spinning star fed back into itself: a color-shifting tunnel with a glow.
