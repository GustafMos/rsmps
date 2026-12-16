# Blob Tracker

_Detect & Track_

Finds bright, dark or very colorful spots in the picture and gives you their boxes (regions).

## How to use

1. Wire a picture into Picture to search.
2. Set Look for and Threshold until the spots you want are found (look at the Detected pixels output).
3. Wire Regions into Track, then into Effects On Regions or Region Overlay.

## Needs to be wired

- **Picture to search** _(needed)_: The picture to search for spots.

## In more detail

Finds bright, dark or vividly colored spots (stars, lights, highlights, shadows) and outputs them as regions. Wire the regions into Region Overlay to draw boxes on them, or Regions To Mask to apply any effect only there.

## Settings

- **Look for**: Choices: Bright spots; Dark spots; Vivid color spots. Starts as Bright spots.
- **Threshold**: Bright: how bright a pixel must be. Dark: how dark. Vivid: how saturated and bright. Starts at 0.8. Goes from 0 to 1.
- **Softness**: Width of the soft edge around the threshold. Starts at 0.05. Goes from 0 to 0.5.
- **Smooth first**: Blurs before measuring so noise does not create tiny regions. Starts at 1 pixels. Goes from 0 to 50.
- **Label**: Text, starting as "blob".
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
- [Color Tracker](detect-color.md)

## See it working

These templates use it. Open one and press play.

- **Different effects on tracked regions** (template): Finds bright spots in your clip, follows them, and gives each one its own look: pixelated, inverted, and so on. Change Give effects to share them out another way.
- **Every thing its own look** (template): Colorful shapes drift across a dark picture and every one gets its own effect and a name tag, even as it moves. Swap the shapes for a camera or video to do it to real things.
