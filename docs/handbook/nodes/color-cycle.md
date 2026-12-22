# Color Cycle

_Color_

Repaints the picture in bands of repeating colors that can flow by themselves.

## How to use

1. Wire a picture or clip into Image.
2. Pick Colors. They flow by themselves; set Moves per loop to 0 to hold still.
3. Bands = how many stripes, Mix = how much of the original shows through. For soft, liquid bands put a Blur before this node.
4. With My colors, each color is a row on the node. Drag a wire onto the dot at the left of a row to use a picture (or another node's color) there instead; the bands then cycle between your pictures (up to 32 colors). Under Advanced, Picture fit says what happens to a picture whose shape differs from the frame.

## Needs to be wired

- **Image** _(needed)_: Wire the picture or clip you want to recolor.

## In more detail

Paints the picture in colors that repeat in bands, like a looping gradient map. Colors follow brightness (or hue and more) and can flow on their own: neon, rainbow and more looks.

## Settings

- **Colors**: Choices: Neon bands; Rainbow; Fire; Ocean; Acid; Black & white bands; My colors. Starts as Neon bands.
- **My colors**: The last color blends back into the first. Each color has its own opacity (less opacity lets the original show through); wire a picture into the dot on a color's row to use it instead (up to 32). A list of colors (6 to start with).
- **Colors follow**: Choices: Brightness; Hue; Saturation; Red; Green; Blue. Starts as Brightness.
- **Bands**: How many times the colours repeat from dark to light. Starts at 2. Goes from 0.1 to 32.
- **Shift**: Slides the colours along. Animate or wire it to move them. Starts at 0. Goes from 0 to 1.
- **Speed**: Colours flow on their own; 0 = still. Whole numbers loop seamlessly. Starts at 1 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Hard bands**: On = flat poster-like bands. Off = smooth blend. A switch, on to start with.
- **Blend through**: How one stop turns into the next. Mix = a plain crossfade. Hue = the color travels around the color wheel. Lightness / Saturation = that one smoothly, the rest switches over in the middle. Grainy dissolve = scattered dots switch over, the same dots every frame. Choices: Mix; Hue, around the wheel; Lightness; Saturation; Grainy dissolve. Starts as Mix.
- **Picture fit** _(advanced)_: What a picture stop does when its shape differs from the frame. Stretch = bent to match. Fill = keeps its shape, covers the frame, the overflow is cut off. Fit inside = keeps its shape and shows all of it; the strips it does not reach are see-through (not the stop color). Choices: Stretch; Fill, crop the rest; Fit inside, clear edges. Starts as Stretch.
- **Reverse**: A switch, off to start with.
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

- [Gradient Map](gradient-map.md)
- [Blur](blur.md)
- [Bloom](bloom.md)

## See it working

These templates use it. Open one and press play.

- **Neon color cycle** (template): Your clip repainted in flowing neon bands of green, pink, violet and orange, with a soft glow and grain. Change Colors on the Color Cycle node.
- **Neon flow background** (template): A moving neon background of flowing green, pink, violet and orange bands. No clip needed. Change Colors or Bands on the Color Cycle node.
- **Trippy Kart** (template): A neon kart race: drive the twisty road, grab the rainbow gems and finish 3 laps.
