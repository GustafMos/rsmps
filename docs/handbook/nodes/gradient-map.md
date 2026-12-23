# Gradient Map

_Color_

Recolors the image by mapping its brightness through a palette: darkest pixels take the first color, brightest the last.

## How to use

1. Wire a picture into Image.
2. To fill a brightness range with a picture instead of a color, drag a wire onto the dot at the left of that color's row. Up to 32 colors can be pictures.
3. Change Gradient, Posterize and Reverse in the panel until it looks right. Gradient: Dark to light.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Gradient**: Dark to light. Wire a picture into the dot on a color's row to show it in that brightness range instead of the color (up to 32). A list of colors (4 to start with).
- **Posterize**: A switch, off to start with.
- **Reverse**: A switch, off to start with.
- **Blend through**: How one stop turns into the next. Mix = a plain crossfade. Hue = the color travels around the color wheel. Lightness / Saturation = that one smoothly, the rest switches over in the middle. Grainy dissolve = scattered dots switch over, the same dots every frame. Choices: Mix; Hue, around the wheel; Lightness; Saturation; Grainy dissolve. Starts as Mix.
- **Picture fit** _(advanced)_: What a picture stop does when its shape differs from the frame. Stretch = bent to match. Fill = keeps its shape, covers the frame, the overflow is cut off. Fit inside = keeps its shape and shows all of it; the strips it does not reach are see-through (not the stop color). Choices: Stretch; Fill, crop the rest; Fit inside, clear edges. Starts as Stretch.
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
- [Color rows](../wires/image.md) _(optional)_: A picture or a color wired into the dot on a color row replaces that color (up to 32 rows).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Recolor](recolor.md)

## See it working

These templates use it. Open one and press play.

- **Melting Sun** (template): A glowing sun drips and melts into a warm, fading trail. Loops exactly. Swap the sun for your own picture.
- **Glow Blobs** (template): Your clip melted into soft bright cyan shapes on near-black, with a strong blue glow, fine scan lines and a thin frame. Change Blob size to taste.
- **Ivy on a wall** (template): Ivy creeping over a stone wall with a window. Animate Growth to watch it spread, or change the wall: the ivy finds its way over the new shape.
