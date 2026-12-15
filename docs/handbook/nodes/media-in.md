# Media In

_Input_

Images and videos to process. Add many files: the graph runs once per file when exporting a batch.

## How to use

1. Add it. It needs no wires: it makes a picture by itself.
2. Choose your file in Media. Change In / out, Frame rate and Full resolution in the panel until it looks right. In / out: Use only this part of each video: drag the two ends. 0 = start of the clip, 1 = its end.
3. Its outputs are Image and Sound: wire the ones you need into the nodes that use them.

## Settings

- **Media**: Your own files: drop them on the node or choose them here.
- **In / out**: Use only this part of each video: drag the two ends. 0 = start of the clip, 1 = its end. Two numbers, starting at 0 and 1 of the picture size (0 to 1). Each goes from 0 to 1.
- **Frame rate**: Play the clip at this many of ITS frames per second (slower or faster than recorded). 0 = the rate stored in the file. Handy for scanned sequences and stop motion. Starts at 0 Hz. Goes from 0 to 240.
- **Full resolution**: Off: media larger than the project frame is read at project size, which saves a lot of memory and looks the same. Turn on to crop or zoom into a large source. A switch, off to start with.
- **Loop video**: Repeat the clip when the project is longer than it. A switch, on to start with.
- **Start offset**: Starts at 0 seconds.
- **Volume**: Only used when the Sound output is connected. Starts at 0 dB. Goes from -60 to 24.
- **Mute**: A switch, off to start with.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Sound](../wires/audio.md): Sound.

## Connect next

- [Camera In](camera-in.md)

## See it working

These templates use it. Open one and press play.

- **Different effects on tracked regions** (template): Finds bright spots in your clip, follows them, and gives each one its own look: pixelated, inverted, and so on. Change Give effects to share them out another way.
- **Boxes on moving things** (template): Finds everything that moves in your clip and draws a numbered box on it. Works best with a steady camera.
- **Face filter (big eyes)** (template): Finds every face in your photo or clip and blows up the eyes, like a selfie-app filter. Pick other effects in Face Warp.
