# Image Expression

_Stylize_

Runs your short lines for every pixel. Each line sets one value from a sum, for example  r = r * 0.5  halves the red.

## How to use

1. Wire a picture into Image. It changes straight away (red and blue swap in the dark parts). Open Recipes to start from another effect.
2. Each line is  name = sum.  Change r g b a (the color of this pixel). Read x y (where it is), bright (how light it is), time, v1 to v4 (the Value sliders). Make names of your own, like  wobble = sin(y * 20).
3. Look at the picture somewhere else with redA(x, y), greenA, blueA, alphaA, brightA. Wire more pictures into B, C, D (Show all inputs) and use redB(x, y) and so on.
4. A wrong line is named and the picture passes through unchanged. Use  phase * tau  inside sin() for a perfect loop.

## In more detail

Write a few short lines that say how every pixel gets its color, like r = mix(r, b, 0.5). Build effects no other node has. Pick a recipe to start.

## Settings

- **Lines to run**: Each line sets one value from a sum, for example r = r * 0.5. Change: r g b a (the color of this pixel, 0 to 1). They start as the color of picture A. Read: x y (0 to 1 across and down), px py (pixels), width height, bright (how light this pixel is), time frame phase (0 to 1 round the loop), v1 v2 v3 v4 (the four Value sliders), pi tau. Look at the picture somewhere else: redA(x, y) greenA(x, y) blueA(x, y) alphaA(x, y) brightA(x, y). The same with B, C, D once a picture is wired there (redB, greenC...). Words: sin cos abs floor fract min max clamp mix step smoothstep sqrt pow atan2 length, rand(n), noise(x, y) and more. a < b ? this : that picks one of two. Make your own names with small letters, like wobble = sin(y * 20). Lines starting with // are notes. Text, starting as "// Swap red and blue in the dark parts
d…".
- **Value 1**: Use it in the lines as v1. Starts at 0.5. Goes from 0 to 1.
- **Value 2**: Use it in the lines as v2. Starts at 0.5. Goes from 0 to 1.
- **Value 3**: Use it in the lines as v3. Starts at 0.5. Goes from 0 to 1.
- **Value 4**: Use it in the lines as v4. Starts at 0.5. Goes from 0 to 1.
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
- [B](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [C](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [D](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Point Expression](point-formula.md)
- [Custom Shader](custom-shader.md)
- [Split Channels](split-channels.md)
