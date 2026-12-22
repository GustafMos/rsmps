# Scanlines

_Stylize_

Draws evenly spaced dark lines across the image, optionally scrolling like an old monitor.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Line spacing, Strength and Line thickness in the panel until it looks right. Line thickness: Fraction of each row taken by the dark line.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Line spacing**: Starts at 4 pixels. Goes from 1.5 to 100.
- **Strength**: Starts at 0.35. Goes from 0 to 1.
- **Line thickness**: Fraction of each row taken by the dark line. Starts at 0.5. Goes from 0.05 to 0.95.
- **Softness**: Starts at 0.5. Goes from 0 to 1.
- **Vertical**: A switch, off to start with.
- **Scroll**: Line spacings the pattern moves: per loop (whole) or per second. 0 = still. Starts at 0 cycles per loop, or per second (the unit button). Goes from -32 to 32, whole numbers only.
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
- [CRT Display](crt-display.md)
- [Analog Video](analog-video.md)

## See it working

These templates use it. Open one and press play.

- **Retro green plasma** (template): Scrolling noise in the four greens of a handheld, with scanlines. Loops exactly.
- **VHS look** (template): A test card through tape wobble, color bleed, scanlines and grain. Put your clip in front of the analog node to use it.
- **Glow Blobs** (template): Your clip melted into soft bright cyan shapes on near-black, with a strong blue glow, fine scan lines and a thin frame. Change Blob size to taste.
