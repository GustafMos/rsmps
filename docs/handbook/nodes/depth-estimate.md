# Depth from Image

_Composite_

Guesses how far away every part of a picture is and makes a depth map: white is near, black is far. Instant, nothing to download.

## How to use

1. Wire a picture into Picture.
2. You can also wire a mask into Subject mask and a mask into Nearer paint (optional).
3. Change Look, Work size and Ground in the panel until it looks right. Look: A preset overrides the cue controls it lists. Choose Custom to use every control as set.
4. Its outputs are Depth, Preview and Mask (near = white): wire the ones you need into the nodes that use them.

## Needs to be wired

- **Picture** _(needed)_: Wire a picture here.

## In more detail

Guesses how far away every part of a picture is from cheap visual cues (lower in frame is nearer, sharp is nearer, the subject is nearer, haze is farther, motion, brightness, color) and makes a depth map: white = near, black = far. Instant, nothing to download. It is a layered GUESS, not a measurement: good enough to give Image to Splats, Defocus, Depth Slice or Image to 3D relief believable depth from one photo. For depth from a neural model, use AI Depth (optional download, runs on your own GPU).

## Settings

- **Look**: A preset overrides the cue controls it lists. Choose Custom to use every control as set. Choices: Custom; Portrait; Landscape; Room / interior; Graphic / logo; Moving camera; Flat with subject. Starts as Custom.
- **Work size**: The depth is worked out at this share of the picture size and enlarged along picture edges. Half is plenty for depth. Choices: Quarter; Half; Full. Starts as Half.
- **Ground**: Lower in the frame = nearer. All cue strengths are relative weights: 0 turns a cue off. Starts at 0.5. Goes from 0 to 1.
- **Horizon** _(advanced)_: Height of the horizon from the top. Everything above it is farthest for the Ground cue. Starts at 0.4 of the picture size (0 to 1). Goes from 0 to 1.
- **Ground curve** _(advanced)_: Above 1 keeps the middle distance far and only the foreground near. Starts at 1. Goes from 0.3 to 3.
- **Room** _(advanced)_: Interior prior: the middle of the frame is far, the edges are near. Starts at 0.15. Goes from 0 to 1.
- **Sky** _(advanced)_: Smooth areas above the horizon are pushed to far. Starts at 0.3. Goes from 0 to 1.
- **Focus** _(advanced)_: Sharp, in-focus detail is nearer; soft, blurred areas are farther. Starts at 0.35. Goes from 0 to 1.
- **Focus spread** _(advanced)_: How far (share of the long side) sharpness and haze are averaged, so texture does not turn into depth noise. Starts at 0.025 of the picture size (0 to 1). Goes from 0.005 to 0.25.
- **Haze** _(advanced)_: Low contrast, low saturation and bluish = far (landscapes). Starts at 0.2. Goes from 0 to 1.
- **Brightness** _(advanced)_: Positive: lighter is nearer. Negative: darker is nearer. Starts at 0. Goes from -1 to 1.
- **Color** _(advanced)_: Positive: the picked color is nearer. Negative: it is farther. For graphics and logos. Starts at 0. Goes from -1 to 1.
- **Picked color** _(advanced)_: A color, starting at #ff3333.
- **Subject**: Pulls the subject forward. Uses the wired Subject mask, or finds the subject itself the way Subject Mask does (from the image border colors). Starts at 0.5. Goes from 0 to 1.
- **Pull forward**: Share of the way from the surroundings to the nearest depth. Starts at 0.5. Goes from 0 to 1.
- **Roundness** _(advanced)_: Domes the subject: its middle comes forward, its edges stay back, so it is rounded rather than a flat cut-out. Starts at 0.7. Goes from 0 to 1.
- **Dome size** _(advanced)_: How far from the subject edge (share of the long side) the dome rises to full height. Starts at 0.1 of the picture size (0 to 1). Goes from 0.01 to 0.5.
- **Motion**: Needs the Flow input (Optical Flow node). Faster-moving parts are nearer. Only meaningful when the CAMERA moves over a still scene; smooth the result with the time nodes. Starts at 0. Goes from 0 to 1.
- **Motion scale** _(advanced)_: Motion per frame that counts as the nearest. Starts at 12 pixels. Goes from 0.5 to 400.
- **Flatten regions**: Averages depth inside regions of similar color so regions are flat and depth edges snap to picture edges. Starts at 0.5. Goes from 0 to 1.
- **Edge snap** _(advanced)_: Higher stops smoothing at smaller color differences. Starts at 0.7. Goes from 0 to 1.
- **Detail** _(advanced)_: How much fine structure of the raw cues survives the smoothing. Starts at 0.15. Goes from 0 to 1.
- **Contrast** _(advanced)_: Starts at 1.5. Goes from 0.2 to 3.
- **Gamma** _(advanced)_: Above 1 darkens the middle (more of the scene is far). Starts at 1. Goes from 0.3 to 3.
- **Near level** _(advanced)_: Output value of the nearest depth. Move both levels toward each other for a shallower scene. Starts at 1. Goes from 0 to 1.
- **Far level** _(advanced)_: Output value of the farthest depth. Starts at 0. Goes from 0 to 1.
- **Invert**: Black = near. A switch, off to start with.
- **Paint strength**: Paint a Roto Paint and wire it to Nearer paint (white pulls nearer) or Farther paint (white pushes farther). The brush softness of the Roto Paint is the falloff. Applied last. Starts at 0.5. Goes from 0 to 1.
- **Stabilize** _(advanced)_: Stretches the depth to the full range using a range measured once at the moment below, so it never flickers. Off = fixed ranges (also flicker-free). A switch, off to start with.
- **Analyze at** _(advanced)_: Moment used for the frozen measurements (Stabilize, and the automatic subject colors on moving pictures). Starts at 0 seconds. Goes from 0 to 3600.

## Wires in

- [Picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Subject mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Nearer paint](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Farther paint](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Flow](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Depth](../wires/image.md): A picture (one frame of a picture or video).
- [Preview](../wires/image.md): A picture (one frame of a picture or video).
- [Mask (near = white)](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Known limitations

A quick guess from the picture, not an AI model. Use AI Depth for real depth.

## Connect next

- [AI Depth](depth-ai.md)
- [Depth Remap](depth-convert.md)
- [Depth Slice](depth-slice.md)

## See it working

These templates use it. Open one and press play.

- **Glow on the undersides** (template): Your picture with a glow only on the parts that face down, like the bottoms of objects. Pick Up, Left or Right on the Facing Mask.
