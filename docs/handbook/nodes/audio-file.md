# Audio File

_Audio Source_

Plays a sound file, or the sound of a video, in time with the playhead.

## How to use

1. Add it. It needs no wires: it makes a sound by itself.
2. Choose your file in Sound file. Change Volume, Repeat the file and Skip into file in the panel until it sounds right. Skip into file: Start playing this far into the file when the playhead is at zero.
3. Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.

## Settings

- **Sound file**: Your own files: drop them on the node or choose them here.
- **Volume**: Starts at 0 dB. Goes from -60 to 24.
- **Repeat the file**: A switch, off to start with.
- **Skip into file**: Start playing this far into the file when the playhead is at zero. Starts at 0 seconds. Goes from 0 to 3600.
- **Own clock** _(advanced)_: The file runs on its own clock instead of following the playhead: Playing starts and pauses it, and every change of Restart count plays it again from the start. For pages and tools that play sounds on demand (a sound board). A switch, off to start with.
- **Playing** _(advanced)_: Only with Own clock: switching it on plays (from where it paused), off pauses. A file with Own clock waits when the project opens: it starts only when this is switched or Restart count changes. A switch, off to start with.
- **Restart count** _(advanced)_: Only with Own clock: each time this number changes the file starts again from the beginning and plays. Starts at 0. At least 0.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Audio](../wires/audio.md): Sound.

## Connect next

- [Audio Timeline](audio-timeline.md)
