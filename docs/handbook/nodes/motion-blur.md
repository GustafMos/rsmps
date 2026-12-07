# Motion Blur

_Time_

Blurs whatever moves, along the way it moves, like a real camera. Things that stand still stay sharp.

## How to use

1. Wire your moving picture (animation or video) into Moving picture.
2. Leave How on Automatic, or choose In-between moments for animation made here and Measured motion for video.
3. Raise Shutter angle for a longer blur: 180 is the classic film look, 360 blurs across a whole frame.
4. Press play or scrub: the blur follows the speed, so slow parts stay crisp.

## Needs to be wired

- **Moving picture** _(needed)_: Wire the moving picture (video or animation) you want to blur. A still picture has no motion and comes back unchanged.

## In more detail

Real camera-style motion blur: things that move get blurred along their own path while still things stay sharp. Choose "In-between moments" for animation made in this project or "Measured motion" for video footage; Automatic picks for you. Frame Blend only ghosts neighbouring frames together, Motion Smear is a glitch (datamosh) effect, and Directional Blur smears everything at one fixed angle. Needs moving footage or animation: a still picture comes back unchanged.

## Settings

- **How**: Animation made in this project can be sampled between frames. Video footage cannot, so its motion is measured instead. Automatic checks which one fits. Choices: Automatic; In-between moments; Measured motion. Starts as Automatic.
- **Shutter angle**: How long the shutter stays open. 180° is the classic film look, 360° blurs across a whole frame, higher looks dreamy. Starts at 180 degrees. Goes from 0 to 720.
- **Quality**: How many in-between moments are averaged. More is smoother but each one re-renders everything wired in, so it gets slower. If fast movement shows stripes, raise it. Starts at 12. Goes from 2 to 32, whole numbers only.

## Wires in

- [Moving picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Frame Blend](frame-blend.md)
- [Directional Blur](directional-blur.md)
- [Motion Smear](motion-smear.md)
