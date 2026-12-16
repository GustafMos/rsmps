# Color Tracker

_Detect & Track_

Finds the places that have one color you pick, and gives you their boxes (regions).

## How to use

1. Wire a picture into Picture to search.
2. Pick the color in Color to find, then widen Tolerance until the whole object is found.
3. Wire Regions into Track, then into Effects On Regions or Region Overlay.

## Needs to be wired

- **Picture to search** _(needed)_: The picture to search for the color.

## In more detail

Finds areas of one picked color, such as a tracking marker or a colored prop, and outputs them as regions. Colors are compared the way the eye sees them (OKLab), so the tolerance feels even across hues.

## Settings

- **Color to find**: A color, starting at #ff261a.
- **Tolerance**: How far a pixel may be from the color (OKLab distance). 0.1 is strict, 0.3 is loose. Starts at 0.15. Goes from 0.01 to 1.
- **Softness**: Starts at 0.04. Goes from 0 to 0.5.
- **Use brightness**: Lower values also match darker or lighter shades of the color. Starts at 0.5. Goes from 0 to 1.
- **Smooth first**: Starts at 1 pixels. Goes from 0 to 50.
- **Label**: Text, starting as "color".
- **Smallest region**: Ignore regions whose box covers less than this percentage of the frame. Starts at 0.05 percent. Goes from 0 to 100.
- **Largest region**: Ignore regions whose box covers more than this percentage of the frame. Starts at 60 percent. Goes from 0 to 100.
- **Most regions**: Starts at 8. Goes from 1 to 64, whole numbers only.
- **Join distance**: Regions closer than this are joined. Regions whose gap is smaller than this (fraction of the frame size) become one. Starts at 0.02 of the picture size (0 to 1). Goes from 0 to 0.5.
- **Box padding**: Grow every box by this fraction of the frame size. Starts at 0.01 of the picture size (0 to 1). Goes from 0 to 0.5.
- **Order**: Choices: Best match first; Largest first; Left to right; Top to bottom. Starts as Best match first.

## Wires in

- [Picture to search](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Regions](../wires/regions.md): Areas found in the picture (such as faces or objects), each with a box.
- [Detected pixels](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Tracker](track.md)
- [Effects On Regions](region-fx.md)
- [Region Overlay](region-overlay.md)
- [Blob Tracker](detect-blobs.md)
