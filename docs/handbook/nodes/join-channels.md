# Join Channels

_Color_

Builds one picture from separate channel pictures. A channel with nothing wired comes from the Base picture.

## How to use

1. Wire a picture into Base (optional): every channel you leave empty comes from it.
2. Wire a gray picture into Red, Green, Blue or Alpha to replace that channel.
3. Use Split Channels to get the gray pictures from a picture, and change them on the way.

## In more detail

Puts gray pictures back together into one picture: one for red, green, blue and alpha (or brightness and two color differences).

## Settings

- **Join from**: Choices: Red, green, blue (The pictures are red, green, blue and alpha); Brightness and color (The pictures are brightness, blue difference, red difference and alpha (what Split Channels gives in its Brightness and color mode)). Starts as Red, green, blue.

## Wires in

- [Red](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Green](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Blue](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Alpha](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Base](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Split Channels](split-channels.md)
- [Channels](channels.md)
