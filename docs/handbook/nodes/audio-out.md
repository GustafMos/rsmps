# Audio Output

_Output_

The speakers and the exported sound track. Everything wired here is mixed together.

## How to use

1. It already works on its own. To feed it, wire a sound into Audio.
2. Change Include in export, Master volume and Sound file in the panel until it does what you want. Include in export: Untick to leave this sound out of exported files. You still hear it while working.
3. Add it, then check the panel for what it does.

## Settings

- **Include in export**: Untick to leave this sound out of exported files. You still hear it while working. A switch, on to start with.
- **Master volume**: Starts at 0 dB. Goes from -60 to 12.
- **Sound file**: The file made when this output is exported on its own (a video gets its sound inside the video file). WAV, AIFF and FLAC are written by the app itself; AAC and Opus WebM by the browser where it can encode them; MP3, Opus OGG, Vorbis and ALAC need the FFmpeg add-on of the desktop app. Choices: WAV 32-bit float; WAV 24-bit; WAV 16-bit; AIFF 24-bit; AIFF 16-bit; FLAC 24-bit; FLAC 16-bit; AAC M4A; Opus WebM; MP3; Opus OGG; Vorbis OGG; ALAC M4A. Starts as WAV 32-bit float.
- **Limiter**: Protects against clipping. A switch, on to start with.
- **Ceiling**: Starts at -1 dB. Goes from -12 to 0.

## Wires in

- [Audio](../wires/audio.md) _(optional)_: Sound. Takes several wires.

## Wires out

Nothing comes out: this node is an end point (it shows or saves what it gets).

## Connect next

- [Output](image-out.md)

## See it working

These templates use it. Open one and press play.

- **Stream alerts over your camera** (template): Your webcam with a stream alerts overlay on top, and the alert sounds sent to the Audio Output. Paste your overlay link into URL on Browser Source. Desktop app only.
- **Draw a spinning cube on an oscilloscope** (template): A cube turns its outlines into a sound that an oscilloscope draws. Press Play and turn the sound up. Swap the cube for any picture.
