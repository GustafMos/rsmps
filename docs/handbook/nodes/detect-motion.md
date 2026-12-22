# Detect Motion

_Detect & Track_

Finds the parts of a video that are moving, and gives you their boxes (regions).

## How to use

1. Wire a video or picture sequence into Picture to search. A still picture has no motion.
2. Lower Change needed if moving things are missed, raise it if too much is found.
3. Wire Regions into Track, then into Effects On Regions or Region Overlay.

## Needs to be wired

- **Picture to search** _(needed)_: The video to look for movement in.

## In more detail

Finds the areas that move, by comparing the current frame with the frame a few frames earlier. Works best with a steady camera. In a looping project the comparison wraps around the loop.

## Settings

- **Frames back**: Larger values catch slow movement but make boxes lag. Starts at 2. Goes from 1 to 30, whole numbers only.
- **Change needed**: Smaller = more sensitive. Starts at 0.1. Goes from 0.005 to 1.
- **Softness**: Starts at 0.3. Goes from 0 to 1.
- **Smooth first**: Blurs both frames before comparing to ignore noise and grain. Starts at 3 pixels. Goes from 0 to 50.
- **Label**: Text, starting as "motion".
- **Smallest region**: Ignore regions whose box covers less than this percentage of the frame. Starts at 0.05 percent. Goes from 0 to 100.
- **Largest region**: Ignore regions whose box covers more than this percentage of the frame. Starts at 60 percent. Goes from 0 to 100.
- **Most regions**: Starts at 8. Goes from 1 to 64, whole numbers only.
- **Join distance**: Regions closer than this are joined. Regions whose gap is smaller than this (fraction of the frame size) become one. Starts at 0.1 of the picture size (0 to 1). Goes from 0 to 0.5.
- **Box padding**: Grow every box by this fraction of the frame size. Starts at 0.01 of the picture size (0 to 1). Goes from 0 to 0.5.
- **Order**: Choices: Best match first; Largest first; Left to right; Top to bottom. Starts as Best match first.
- **Live delay** _(advanced)_: On a live source: By pictures counts drawn pictures, so the delay grows when the computer is slow. By the clock keeps the delay the same in seconds and gets choppier instead. Choices: By pictures; By the clock. Starts as By pictures.

## Wires in

- [Picture to search](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Regions](../wires/regions.md): Areas found in the picture (such as faces or objects), each with a box.
- [Moving pixels](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Tracker](track.md)
- [Effects On Regions](region-fx.md)
- [Region Overlay](region-overlay.md)

## See it working

These templates use it. Open one and press play.

- **Boxes on moving things** (template): Finds everything that moves in your clip and draws a numbered box on it. Works best with a steady camera.
