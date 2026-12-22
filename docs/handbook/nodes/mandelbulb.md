# Mandelbulb

_Generate_

A fractal in three dimensions: a knobbly, endlessly detailed bulb that the camera circles while its shape slowly swings. Heavy: lower Resolution or Steps if playback stutters.

## How to use

1. It already works on its own. To feed it, wire a picture into Texture.
2. Change Power, Morph and Camera distance in the panel until it looks right. Power: 8 is the classic bulb. Lower is rounder, higher has more knobs.
3. Use the Image output: wire it into the next effect, or into Output to see the result.
4. To turn around it, drag on the picture with the middle mouse button. On a phone, press Orbit view, then drag.

## Settings

- **Power**: 8 is the classic bulb. Lower is rounder, higher has more knobs. Starts at 8. Goes from 2 to 16.
- **Morph**: The power swings up and down by this much, once per loop, so the shape breathes. Starts at 1. Goes from 0 to 6.
- **Camera distance**: Starts at 2.2. Goes from 1.2 to 8.
- **Orbit**: Whole trips of the camera round the bulb per loop. 0 = still. Starts at 1. Goes from -8 to 8, whole numbers only.
- **Turn**: Starts at 30 degrees. Goes from -180 to 180.
- **Height**: Starts at 20 degrees. Goes from -85 to 85.
- **Colors**: Choices: Psychedelic; Fire; Ocean; Neon; Sunset; Acid; Ice; Black and white. Starts as Sunset.
- **Color bands**: Starts at 0.5. Goes from 0.1 to 8.
- **Color cycles**: Times the colours run through per loop. Starts at 0. Goes from -8 to 8, whole numbers only.
- **Background**: Alpha 0 = transparent, to put the bulb over a picture. A color, starting at #0d0f1a.
- **Texture amount** _(advanced)_: With a picture or video wired into Texture: how much of the surface colour comes from it instead of the colour set. Starts at 1. Goes from 0 to 1.
- **Texture repeats** _(advanced)_: How many times the picture goes round the bulb. Starts at 1. Goes from 1 to 8, whole numbers only.
- **Texture spin** _(advanced)_: Whole trips of the picture round the bulb per loop. Starts at 0. Goes from -8 to 8, whole numbers only.
- **Relief** _(advanced)_: Bright parts of the picture push the surface out, dark parts pull it in (the other way round below 0). A video makes the surface move. Starts at 0. Goes from -0.5 to 0.5.
- **Detail** _(advanced)_: Rounds of the formula. More = finer surface, more cost. Starts at 8. Goes from 3 to 16, whole numbers only.
- **Steps** _(advanced)_: How far the ray is followed into the creases. More = deeper detail, more cost. Starts at 64. Goes from 16 to 200, whole numbers only.
- **Resolution** _(advanced)_: The bulb is rendered at this share of the frame and enlarged. Choices: Quarter, fastest; Half; Full, slowest. Starts as Half.

## Wires in

- [Texture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Fractal](fractal.md)
- [Reaction Diffusion](reaction-diffusion.md)
- [Hypercube](hypercube.md)
