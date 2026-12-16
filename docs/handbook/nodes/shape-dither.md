# Shape Dither

_Stylize_

Rebuilds the picture out of a grid of shapes. Which shape, and how big, depends on how bright that spot is.

## How to use

1. Wire a picture or clip into Image. It looks right straight away: a dark background, small circles in the middle tones, hearts in the bright parts, each in the color of the picture.
2. Change Cell size for a finer or chunkier grid. Turn up Random rotation for a scattered look.
3. In Tones, pick a shape for each brightness band. Add band splits one in two, Even out spaces them equally, Reverse swaps dark and light shapes.
4. To use your own shape, press Use a Shape node on a band (or wire any picture, such as a Shape node, into Shape A) and pick Shape A for that band. Only the drawn part is stamped, cropped to fit the cell.

## Needs to be wired

- **Image** _(needed)_: Wire the picture or clip you want to turn into shapes.

## In more detail

Turns the picture into a grid of little shapes. Dark parts get no shape or tiny ones, bright parts get big ones, and you choose which shape each brightness gets: circles, stars, hearts, or a picture of your own.

## Settings

- **Cell size**: One shape per square cell of this size, counted from the top left corner. Small = fine, large = chunky. Wire Pixelate's Pixel size in, or pick it under Same pixel size as..., to line effects up. Starts at 14 pixels. Goes from 3 to 160.
- **Shape size**: How big the shapes are compared with their cell. Over 100% lets neighbours overlap. Starts at 100 percent. Goes from 10 to 200.
- **Tone scaling**: 0 = every shape in a tone band has the same size. 1 = inside a band, brighter spots also get bigger shapes. Starts at 0.5. Goes from 0 to 1.
- **Layout**: Choices: Square grid; Offset rows (Every other row is shifted hs a cell, like bricks). Starts as Square grid.
- **Rotation**: Turns every shape. Starts at 0 degrees. Goes from -180 to 180.
- **Random rotation**: Each shape is turned a random amount up to this many degrees either way. It stays the same from frame to frame. Starts at 0 degrees. Goes from 0 to 180.
- **Random seed**: Change it for a different scatter. Starts at 1. Goes from 0 to 999, whole numbers only.
- **Soft edges**: 0 = crisp edges, 1 = blurry, soft shapes. Starts at 0.2. Goes from 0 to 1.
- **Swap dark/light**: Dark parts of the picture get the big shapes instead. A switch, off to start with.
- **Colors**: Choices: Picture colors; One color. Starts as Picture colors.
- **Shape color**: A color, starting at #ff598c.
- **Background**: Behind the shapes. Lower its alpha to see through. A color, starting at #09080d.
- **Tones**: Set it in the panel and watch what changes.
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
- [Shape A](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Shape B](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Shape C](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Shape D](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Dot Screen](dot-screen.md)
- [Halftone](halftone.md)
- [Brush Strokes](brush-strokes.md)

## See it working

These templates use it. Open one and press play.

- **Shape Dither** (template): Your picture or clip rebuilt from a grid of shapes on a dark background: small circles in the middle tones, hearts in the bright parts. Pick other shapes under Tones.
