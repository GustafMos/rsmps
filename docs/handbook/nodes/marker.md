# Tracking Marker

_Generate_

The black and white square that Marker Camera looks for.

## How to use

1. It already works on its own. To feed it, wire a picture into Size from.
2. Change Marker, Size and Top edge in the panel until it looks right. Marker: Six different markers exist. Marker Camera can follow any, or one by number.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## In more detail

The black and white square that Marker Camera looks for. Show it full screen on a tablet or a second phone lying flat and it works like a printed marker (turn the screen brightness down a little if the camera sees it blown out). To print one on paper, use the Print button of Marker Camera.

## Settings

- **Marker**: Six different markers exist. Marker Camera can follow any, or one by number. Choices: Marker 1; Marker 2; Marker 3; Marker 4; Marker 5; Marker 6. Starts as Marker 1.
- **Size**: Width of the black square as a fraction of the picture's shorter side. The rest stays white: the marker needs that white margin to be found. Starts at 0.7 of the picture size (0 to 1). Goes from 0.1 to 0.85.
- **Top edge**: Which way the marker's top edge points on the screen. The scene's "away" direction follows the top edge. Choices: Up; Right; Down; Left. Starts as Up.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Flower Net](flower-net.md)
- [Nested Rooms](nested-rooms.md)
- [TV Wall](tv-wall.md)

## See it working

These templates use it. Open one and press play.

- **An object standing on a marker** (template): Augmented reality with a printed marker. Put a Camera In (back camera) in place of the marker picture, print the marker from Marker Camera, and walk round it.
