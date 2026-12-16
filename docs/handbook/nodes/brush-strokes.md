# Brush Strokes

_Stylize_

Turns the picture into a painting made of separate brush strokes that follow the forms in it.

## How to use

1. Wire a picture or clip into Image. It looks painted straight away.
2. Change Brush size: small = fine strokes, large = big bold strokes.
3. Raise Passes to lay finer brushes over the first one, mostly where the picture has detail.
4. Move Sharpness toward crisp for hard-edged strokes, or soft for blended ones. More controls changes stroke length and bristles.

## Needs to be wired

- **Image** _(needed)_: Wire the picture or clip you want to repaint.

## In more detail

Repaints the picture as visible brush strokes, like a loose oil or gouache painting. Strokes follow the shapes and stop at edges. Finer brushes add detail where the picture has it.

## Settings

- **Brush size**: How big the strokes of the finest brush are. Small = fine strokes, large = big bold strokes. Starts at 12 pixels. Goes from 3 to 80.
- **Sharpness**: Soft = strokes blend into each other. Crisp = every stroke has a clear edge. Starts at 0.6. Goes from 0 to 1.
- **Passes**: Each pass lays a finer brush over the last, mostly where the picture has detail. Starts at 2. Goes from 1 to 4, whole numbers only.
- **Edge sensitivity**: Higher = strokes stop at edges so shapes stay readable, and finer brushes gather on the edges. Starts at 0.6. Goes from 0 to 1.
- **More controls**: A switch, off to start with.
- **Stroke length**: How long each stroke is, compared with the brush size. Starts at 2.2. Goes from 0.8 to 3.5.
- **Stroke width**: How wide each stroke is, compared with the brush size. Starts at 0.8. Goes from 0.3 to 1.5.
- **Brush growth**: How much bigger the first brush is than the next one. 1 = every pass the same size. Starts at 2. Goes from 1 to 3.
- **Texture**: Bristle streaks along each stroke. Starts at 0.5. Goes from 0 to 1.
- **Seed**: Change to lay the strokes down differently. Starts at 0. Goes from 0 to 9999, whole numbers only.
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

- [Kuwahara](kuwahara.md)
- [Watercolor](watercolor.md)
- [Shape Dither](shape-dither.md)

## See it working

These templates use it. Open one and press play.

- **Painted** (template): Your picture or clip repainted as visible brush strokes that follow the shapes, like a loose oil painting. Change Brush size and Passes.
