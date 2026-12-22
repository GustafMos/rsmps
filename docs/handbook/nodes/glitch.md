# Digital Glitch

_Filter_

A broken video stream or crashing GPU: macroblocks jump, slices tear and crawl, colors split, lines stick, blocks go to coarse steps or wrong colors, the picture freezes, stutters or.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Look, Freeze and Intensity in the panel until it looks right. Look: A preset overrides the controls it lists. Choose Custom to use every control below as set.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

A broken video stream or crashing GPU: macroblocks jump, slices tear and crawl, colors split, lines stick, blocks go to coarse steps or wrong colors, the picture freezes, stutters or shows two moments at once, with an occasional flash. Glitches come as abrupt events: a new pattern appears on one frame, is held for a few frames and is gone, in bursts with calm stretches between. Hashed from the seed and the frame, so it is repeatable and loops exactly. It animates by itself; tick Freeze for one fixed glitch. Wire a number into Trigger (sound, beat, tap) to fire a glitch on demand.

## Settings

- **Look**: A preset overrides the controls it lists. Choose Custom to use every control below as set. Choices: Custom; Subtle stream errors; Broken stream; Datamoshed; GPU crash; Signal loss; Stutter. Starts as Custom.
- **Freeze**: One fixed glitch that does not move (uses no clock). Off = the glitch animates by itself. A switch, off to start with.
- **Intensity**: Scales how strong every kind of error is. Starts at 1. Goes from 0 to 2.
- **Events per second**: How many new glitches start each second, on average. 0 = clean (unless Trigger fires). Starts at 4. Goes from 0 to 20.
- **Burst**: 0 = events spread evenly. 1 = a few bursts of bad frames with long clean stretches. Starts at 0.65. Goes from 0 to 1.
- **Hold** _(advanced)_: Typical length of an event in frames (they are long-tailed: many short, a few long). Starts at 3. Goes from 1 to 8, whole numbers only.
- **Calm** _(advanced)_: How clean the quiet stretches between events are. 1 = perfectly clean, lower = a faint tearing and split remains. Starts at 0.9. Goes from 0 to 1.
- **Re-roll** _(advanced)_: Displaced blocks pick new offsets every N frames, so a held event still shimmers. Starts at 2. Goes from 1 to 12, whole numbers only.
- **Trigger**: While above 0.5 a strong glitch is forced. Connect a beat, a sound level or a phone tap. Starts at 0. Goes from 0 to 1.
- **Seed** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Blocks** _(advanced)_: Macroblocks that jump sideways or copy from elsewhere. Each amount is the chance that an event contains that kind. Starts at 0.9. Goes from 0 to 1.
- **Tears** _(advanced)_: Horizontal slices that slide sideways and crawl. Starts at 0.7. Goes from 0 to 1.
- **RGB split** _(advanced)_: The color channels kick apart. Starts at 0.6. Goes from 0 to 1.
- **Smear** _(advanced)_: A row or column repeats across a band (a stuck line). Starts at 0.3. Goes from 0 to 1.
- **Blockiness** _(advanced)_: Blocks go to a local average with coarse color steps, like a starved video codec. Starts at 0.35. Goes from 0 to 1.
- **Stutter** _(advanced)_: The whole frame holds an earlier picture for the event. Needs a moving input. Starts at 0.2. Goes from 0 to 1.
- **Time tear** _(advanced)_: Top and bottom of the picture show two different moments. Needs a moving input. Starts at 0.12. Goes from 0 to 1.
- **Bit rot** _(advanced)_: Wrong colors in blocks: swapped, inverted, bit-flipped or hue-shifted. Starts at 0.25. Goes from 0 to 1.
- **Scan jitter** _(advanced)_: Groups of lines wobble sideways. Starts at 0.3. Goes from 0 to 1.
- **Flash** _(advanced)_: A single bright frame: inverted or white noise. Use sparingly. Starts at 0.06. Goes from 0 to 1.
- **Block size** _(advanced)_: Size of the jumping blocks. Wire Pixelate's Pixel size in, or pick it under Same pixel size as..., and each block is that many art pixels wide (see Pixels per block). A Look other than Custom sets its own block size, so picking a Pixel size switches Look to Custom. Starts at 40 pixels. Goes from 4 to 300.
- **Pixels per block** _(advanced)_: Block size times this number. With a wired Pixel size, 3 makes every block 3 art pixels wide, so blocks stay on the pixel grid. Starts at 1. Goes from 1 to 32, whole numbers only.
- **Shift** _(advanced)_: How far slices slide. Starts at 110 pixels. Goes from 0 to 800.
- **Split** _(advanced)_: How far the color channels kick apart. Starts at 14 pixels. Goes from 0 to 100.
- **Live delay** _(advanced)_: On a live source: By pictures counts drawn pictures, so the delay grows when the computer is slow. By the clock keeps the delay the same in seconds and gets choppier instead. Choices: By pictures; By the clock. Starts as By pictures.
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

- [Datamosh](datamosh.md)
- [Codec Datamosh](datamosh-real.md)
- [Pixel Sort](pixel-sort.md)
