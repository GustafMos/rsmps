# Noise

_Generate_

Fractal noise texture. Animates and loops seamlessly over the project duration.

## How to use

1. It already works on its own. To feed it, wire a picture into Size from.
2. Change Scale, Detail and Evolution per loop in the panel until it looks right. Evolution per loop: 0 = still.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Settings

- **Scale**: Starts at 200 pixels. Goes from 1 to 4000.
- **Detail**: Starts at 4. Goes from 1 to 8, whole numbers only.
- **Evolution per loop**: 0 = still. Starts at 0. Goes from 0 to 16.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Color A**: A color, starting at #000000.
- **Color B**: A color, starting at #ffffff.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Mandelbulb](mandelbulb.md)
- [Pattern](pattern.md)
- [Voronoi](voronoi.md)

## See it working

These templates use it. Open one and press play.

- **Retro green plasma** (template): Scrolling noise in the four greens of a handheld, with scanlines. Loops exactly.
- **Screen Wall** (template): One picture across separate screens (phones, tablets, a monitor). Three example screens are placed: select Screen Wall and drop a photo of yours.
- **Touch the wall** (template): Touch a phone, tablet or monitor of a Screen Wall and a ring follows your finger across all the screens. Scan the code on each screen, then touch any of them. Wire Screen Touch's Position into anything that should follow a finger.
