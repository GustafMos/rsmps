# Glow

_Filter_

Puts a soft glow around the shapes, text or lines in your picture.

## How to use

1. Wire a picture, text or cutout into Image. Cutouts and text get a halo around the outside; a plain photo gets glowing edges.
2. Pick One color under Color for a neon look, then choose the color.
3. Make Radius bigger for a wider halo and Intensity higher for a brighter one.
4. For glow only on the bright spots of a photo, use Bloom instead.

## Needs to be wired

- **Image** _(needed)_: Wire the picture, text or cutout that should glow.

## In more detail

Adds a soft coloured light around shapes and lines, whatever their brightness (Bloom only glows the bright parts).

## Settings

- **Glow from**: Automatic: a halo around the shape if the picture has see-through parts, otherwise glowing edges. Choices: Automatic; Around the shape; Along edges; Whole picture. Starts as Automatic.
- **Radius**: Starts at 28 pixels. Goes from 0 to 300.
- **Intensity**: Starts at 3. Goes from 0 to 6.
- **Color**: Choices: Picture's own colors; One color. Starts as Picture's own colors.
- **Glow color**: A color, starting at #59d9ff.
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

- [Bloom](bloom.md)
- [Halation](halation.md)

## See it working

These templates use it. Open one and press play.

- **Glow on the undersides** (template): Your picture with a glow only on the parts that face down, like the bottoms of objects. Pick Up, Left or Right on the Facing Mask.
- **Lines between nearby dots** (template): A ball of dots joined by thin glowing lines, like a constellation or a network. Change Links per point on Connect Points, or swap the ball for your own model or picture.
- **Neon tube drawing on** (template): A glowing neon tube draws itself along a spiral, over and over. Change the shape on 3D Path, the thickness and color on Tube Along Path, or draw your own path.
