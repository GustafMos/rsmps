# Split Channels

_Color_

Takes a picture apart into four gray pictures, one for each channel. Work on one of them, then put them back together with Join Channels.

## How to use

1. Wire a picture into Image.
2. Pick what to split into: Red, green, blue, or Brightness and color.
3. Wire the output you want into an effect, for example a blur on just the red channel.
4. Wire the four outputs into Join Channels to get one picture again.

## Needs to be wired

- **Image** _(needed)_: Wire the picture to take apart here.

## In more detail

Takes a picture apart into four gray pictures: red, green, blue and alpha (or brightness and two color differences).

## Settings

- **Split into**: Choices: Red, green, blue (Three gray pictures that say how much red, green and blue each spot has, plus alpha); Brightness and color (One gray picture of how bright each spot is, and two that carry only the color (blue and red difference), plus alpha. Good for blurring color without softening detail). Starts as Red, green, blue.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Red](../wires/image.md): A picture (one frame of a picture or video).
- [Green](../wires/image.md): A picture (one frame of a picture or video).
- [Blue](../wires/image.md): A picture (one frame of a picture or video).
- [Alpha](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Join Channels](join-channels.md)
- [Channels](channels.md)
