# Droste

_Transform_

Puts the picture inside itself for ever, as a tunnel or a spiral. Wire a sound's wave into Edge wobble and the edge of every copy wiggles like the sound.

## How to use

1. Wire a picture into Image. You get copies of it shrinking toward the middle.
2. Set Spiral arms to 1 to wind the copies into a spiral, and Zoom to 1 to fall into it.
3. For edges that move with music: add an Oscilloscope, wire its Wave into Edge wobble, and wire a sound into the Oscilloscope. Or press "Wobble the edges with a sound" below.
4. Turn Wobble size up or down. Wave goes: pick once round every copy, or stretched along the whole spiral.

## In more detail

The picture inside itself, for ever: nested copies that shrink toward the middle, straight or wound into a spiral, in the outline of a frame, circle, hexagon, star, flower or heart, with an endless zoom that loops. Wire an Oscilloscope into Edge wobble and the edges of the copies wave with the sound. A second picture (noise) in Driver can push the whole spiral about.

## Settings

- **Shrink**: How many times smaller each copy is than the one around it. Starts at 4. Goes from 1.2 to 32.
- **Spiral arms**: 0 = copies straight inside each other. 1 = one spiral. More arms, or below 0 for the other way round. Starts at 1. Goes from -6 to 6, whole numbers only.
- **Copy shape**: The outline of every copy. Picture frame: each copy is the whole picture. The others cut each copy to that shape. Choices: Picture frame; Round; Square; Diamond; Hexagon; Triangle; Star; Flower; Heart. Starts as Picture frame.
- **Points**: Starts at 5. Goes from 2 to 16, whole numbers only.
- **Petals**: Scallops round every turn of the spiral: it becomes a flower or a cog. 0 = smooth. Starts at 0. Goes from 0 to 24, whole numbers only.
- **Petal depth** _(advanced)_: Starts at 0.15. Goes from 0 to 1.
- **Petal spin** _(advanced)_: Whole turns of the petals per loop. Starts at 0. Goes from -8 to 8, whole numbers only.
- **Whirl**: Turns the copies more the further in they are: a whirlpool. Works with any number of arms. Starts at 0. Goes from -3 to 3.
- **Center** _(advanced)_: Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1). Each goes from 0 to 1.
- **Zoom**: Copies travelled per loop. Above 0 falls in, below 0 flies out, 0 = still. Starts at 1. Goes from -8 to 8, whole numbers only.
- **Spin**: Whole turns per loop. Starts at 0. Goes from -8 to 8, whole numbers only.
- **Rotate**: Starts at 0 degrees. Goes from -180 to 180.
- **Wobble size**: With a wave wired into Edge wobble: how far the edge of each copy moves, as a part of one copy. Bright parts of the wave push it out, dark parts in. Starts at 0.5. Goes from 0 to 1.
- **Wave goes**: Once round: every turn of an edge shows the whole wave, so all copies wobble alike. Along the whole spiral: the wave is stretched over several turns, so the wobble travels inward. Choices: Once round every copy; Along the whole spiral. Starts as Once round every copy.
- **Turns per wave** _(advanced)_: Only for "Along the whole spiral": how many turns of the spiral one whole wave covers. Starts at 4. Goes from 0.25 to 32.
- **Driver push**: With a picture wired into Driver: how far its bright and dark parts push the spiral in and out, in copies. Wire Noise for a dreamy drift, an Oscilloscope for a spiral that follows the sound. Starts at 0.5. Goes from -3 to 3.
- **Driver turn** _(advanced)_: How far the driver turns the spiral round its middle. Starts at 0. Goes from -3 to 3.
- **Driver reads** _(advanced)_: On screen: the driver picture sits over the frame. Along the spiral: it is wrapped round the spiral, so the same disturbance repeats in every copy. Choices: As it lies on screen; Along the spiral. Starts as As it lies on screen.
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
- [Driver](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Edge wobble](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Oscilloscope](oscilloscope.md)
- [Noise](noise.md)

## See it working

These templates use it. Open one and press play.

- **Spiral that wobbles with the music** (template): A picture spiraling in and in, with the edge of every copy moving like the sound. Swap the Oscillator for your sound and the colored cells for your picture.
