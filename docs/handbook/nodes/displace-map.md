# Displace

_Filter_

Warps one picture with another: the Map picture says where every pixel of the Image moves.

## How to use

1. Wire a picture into Image and a picture into Map.
2. You can also wire a mask into Mask (optional).
3. Change Map type, Scale X and Scale Y in the panel until it looks right. Scale X: How far the strongest map value moves pixels sideways: content moves toward + (right).
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.
- **Map** _(needed)_: Wire a picture here.

## In more detail

Warps one picture with another: the Map picture says where every pixel of the Image moves. Use Red and green for classic displacement maps (mid gray = no move), Brightness slope for refraction through a bump or glass (pixels are pushed along the slope of the map), a Normal map for lens and water looks, or an Optical Flow output to move pixels along the footage motion. Split the color channels for a prism edge, scroll the map for heat haze, and keep pixel art on its art grid. For warping with moving noise instead of a picture, use Turbulent Displace.

## Settings

- **Map type**: Red and green: red moves pixels sideways, green up and down, mid gray stays. Brightness slope: pixels are pushed along the slope of the map, like looking through bumpy glass. Normal map: the tilt of each pixel of a normal map. Optical flow: the motion picture of an Optical Flow node. Choices: Red and green; Brightness slope; Normal map; Optical flow. Starts as Red and green.
- **Scale X**: How far the strongest map value moves pixels sideways: content moves toward + (right). Starts at 20 pixels. Goes from -1000 to 1000.
- **Scale Y**: Content moves toward + (down). Starts at 20 pixels. Goes from -1000 to 1000.
- **Slope width**: How far apart the two samples are that measure the slope. Bigger = softer, wider refraction. Starts at 3 pixels. Goes from 0.5 to 100.
- **Flow frames** _(advanced)_: How many frames of motion to move the pixels by. 1 = one frame forward along the flow, negative = backward. Starts at 1. Goes from -16 to 16.
- **Flip normal Y** _(advanced)_: For DirectX style normal maps (green points down). A switch, off to start with.
- **Prism split**: Red moves further and blue less (or the other way with a negative value): colored fringes along the warped edges. 0 = off. Starts at 0. Goes from -2 to 2.
- **Edges**: What pixels pulled from outside the picture show. Choices: Stretch; Mirror; Wrap; Transparent. Starts as Stretch.
- **Map scale**: Zoom of the map. The map repeats when it is smaller than the picture. Starts at 1. Goes from 0.05 to 20.
- **Map offset X** _(advanced)_: Starts at 0 of the picture size (0 to 1). Goes from -1 to 1.
- **Map offset Y** _(advanced)_: Starts at 0 of the picture size (0 to 1). Goes from -1 to 1.
- **Map scroll X**: Map widths the map slides sideways: per loop (whole, so it loops exactly) or per second. 0 = still. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Map scroll Y**: Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Snap to art pixels** _(advanced)_: On an art-grid picture (Pixelate) every art pixel moves as a whole by whole art pixels, so pixel art stays crisp. Off = smooth warping of the enlarged picture. A switch, on to start with.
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
- [Map](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Glass](glass.md)
- [Turbulent Displace](displace.md)
- [Liquid Warp](liquid-warp.md)
