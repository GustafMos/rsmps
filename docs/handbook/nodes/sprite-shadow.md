# Drop Shadow

_Pixel Art_

Adds a shadow behind a sprite: a flat drop shadow (the silhouette moved by an offset), a ground shadow (the silhouette flattened and skewed along a ground line) or a contact blob (an.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Shadow, Offset and Ground line in the panel until it looks right. Offset: Art pixels, x to the right, y down.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Adds a shadow behind a sprite: a flat drop shadow (the silhouette moved by an offset), a ground shadow (the silhouette flattened and skewed along a ground line) or a contact blob (an ellipse under the feet). Hard pixels; transparency can be solid or a retro dither pattern. Works on the art grid.

## Settings

- **Shadow**: Choices: Drop shadow; Ground shadow; Contact blob. Starts as Drop shadow.
- **Offset**: Art pixels, x to the right, y down. Two numbers, starting at 1 and 1 pixels. Each goes from -64 to 64.
- **Ground line**: Where the feet touch the ground, as a fraction of the picture height from the top. Starts at 0.95 of the picture size (0 to 1). Goes from 0 to 1.
- **Flatten**: Height of the shadow compared with the sprite. Starts at 0.4. Goes from 0.05 to 1.5.
- **Skew**: Sideways lean of the shadow: pixels moved per pixel of height. Starts at 0.5. Goes from -2 to 2.
- **Toward viewer**: Cast the shadow downward (in front of the feet) instead of upward behind them. A switch, off to start with.
- **Center**: Horizontal position of the blob, fraction of the picture width. Starts at 0.5 of the picture size (0 to 1). Goes from 0 to 1.
- **Blob radius**: Half width and half height, art pixels. Two numbers, starting at 10 and 3 pixels. Each goes from 1 to 512.
- **Color**: A color, starting at #000000.
- **Opacity**: Starts at 0.5. Goes from 0 to 1.
- **Transparency**: Solid blend mixes the shadow color with what is behind it. The others keep the shadow fully opaque on some pixels only (retro look, no new colors): Dither follows Opacity, Checkerboard and Scan lines are half and half. Choices: Solid blend; Dither; Checkerboard; Scan lines. Starts as Solid blend.
- **Shadow only**: Output just the shadow, without the sprite. A switch, off to start with.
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

- [Autotile](autotile.md)
- [Pixel Cleanup](clean-pixels.md)
- [Dither](dither.md)

## See it working

These templates use it. Open one and press play.

- **Sticker sheet** (template): Six drawn stickers with a white rim and a soft shadow on a plain page. Select Six stickers and draw another: it gets the same rim and shadow.
