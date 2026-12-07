# Fractal

_Generate_

Mandelbrot, Julia, Burning ship, Tricorn, Newton and Phoenix fractals with zoom, spin, breathing and colours that cycle with the loop.

## How to use

1. It already works on its own. To feed it, wire a picture into Picture.
2. Change Fractal, Move and Zoom in the panel until it looks right. Move: Where you look, from the usual view of this fractal.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## In more detail

Mandelbrot, Julia, Burning ship, Tricorn, Newton and Phoenix fractals with zoom, spin, breathing and colours that cycle with the loop. Wire a picture in and it is stamped along the fractal’s shapes.

## Settings

- **Fractal**: Choices: Mandelbrot; Julia; Burning ship; Tricorn; Newton; Phoenix. Starts as Mandelbrot.
- **Move**: Where you look, from the usual view of this fractal. Two numbers, starting at 0 and 0. Each goes from -4 to 4.
- **Zoom**: Each step doubles the size. Beyond about 17 the picture goes blocky: the numbers run out of digits. Starts at 0. Goes from -2 to 17.
- **Rotate**: Starts at 0 degrees. Goes from -180 to 180.
- **Detail**: Rounds per pixel. More shows finer filaments (needed when zoomed in) and costs more. Starts at 120. Goes from 8 to 600, whole numbers only.
- **Power**: 2 is the classic. 3 and up give more arms. Starts at 2. Goes from 2 to 8.
- **Julia number**: Every value is a different Julia set. Try -0.4, 0.6 or 0.285, 0.01. Two numbers, starting at -0.8 and 0.156. Each goes from -2 to 2.
- **Julia motion**: The Julia number circles by this much each loop, so the shape morphs. Starts at 0.05. Goes from 0 to 1.
- **Colors**: Choices: Psychedelic; Fire; Ocean; Neon; Sunset; Acid; Ice; Black and white. Starts as Psychedelic.
- **Color bands** _(advanced)_: How quickly the colours repeat going outward. Starts at 1. Goes from 0.05 to 10.
- **Inside color** _(advanced)_: A color, starting at #000000.
- **Color cycles**: Times the colours run through per loop. 0 = still. Starts at 1. Goes from -8 to 8, whole numbers only.
- **Spin**: Whole turns per loop. Starts at 0. Goes from -8 to 8, whole numbers only.
- **Zoom breathing**: Zooms in by this many steps and back out again, once per loop. Starts at 0. Goes from 0 to 6.
- **Picture size** _(advanced)_: Size of the wired picture inside the fractal (smaller number = larger picture). Starts at 0.5. Goes from 0.05 to 4.
- **Smooth edges** _(advanced)_: Four samples per pixel: cleaner filaments, four times the cost. A switch, off to start with.

## Wires in

- [Picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Mandelbulb](mandelbulb.md)
- [Reaction Diffusion](reaction-diffusion.md)
- [Hypercube](hypercube.md)
