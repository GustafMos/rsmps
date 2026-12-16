# Scope

_Color_

Draws a waveform, RGB parade, histogram or vectorscope of its input as a picture, so you can look at it in the viewer or feed it to a Picture-in-Picture.

## How to use

1. Wire a picture into Image.
2. Change Scope, Channels and Height in the panel until it looks right. Height: Height of the scope picture; waveforms, parades and histograms are twice as wide, the vectorscope is square.
3. Use the Scope output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Draws a waveform, RGB parade, histogram or vectorscope of its input as a picture, so you can look at it in the viewer or feed it to a Picture-in-Picture. Scopes are display-referred: they read the values as stored, with Rec.709 luma and chroma.

## Settings

- **Scope**: Choices: Waveform; RGB parade; Histogram; Vectorscope. Starts as Waveform.
- **Channels**: Choices: Luma; RGB overlay. Starts as Luma.
- **Height**: Height of the scope picture; waveforms, parades and histograms are twice as wide, the vectorscope is square. Starts at 384. Goes from 128 to 1024, whole numbers only.
- **Samples**: The picture is decimated to this many sample rows (waveform) or this many samples per side (histogram, vectorscope) before counting. Starts at 192. Goes from 32 to 512, whole numbers only.
- **Brightness**: Starts at 1. Goes from 0.1 to 10.
- **Graticule**: Reference lines: 0, 25, 50, 75 and 100%; on the vectorscope the 75% color-bar targets and the skin-tone line. A switch, on to start with.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Scope](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Exposure](exposure.md)
- [Levels](levels.md)
- [Color Correct](color-adjust.md)
