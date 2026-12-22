# Screen Wall

_Transform_

Lays one picture across many separate screens. Every screen shows a square code; you take one photo of all of them and the node learns where each one is.

## How to use

1. Wire the picture you want on the wall into Image. It shows every screen's outline and number once they are placed.
2. Scan the QR code on each phone, or press Add a wired display for a monitor plugged into this computer. Each screen shows its code. In the desktop app phones join over your Wi-Fi with no account; wired displays need no network at all.
3. Take one photo of all the screens, or drop a photo into the node panel. The screens appear on the picture.
4. Moved a phone? Take the photo again, or drag its corners on the picture. To react to fingers, press Add touch input (or wire Touches into a Screen Touch).

## Needs to be wired

- **Image** _(needed)_: Wire the picture to run across the screens.

## In more detail

Run one picture across many separate screens (phones, tablets, old monitors). Each screen shows a code; one photo of them all gives every screen's place. Outlines and numbers are drawn on the picture.

## Settings

- **Screens**: The screens and where they are on the wall. Made by the photo and the list in the panel; drag them on the picture to tidy.
- **Show Screens**: Draws the outline and number of every screen on the picture, so you see the layout. Off: the picture goes on unchanged. A switch, on to start with.
- **Wall shape** _(advanced)_: Wall width divided by height, found from the last photo. For information. Starts at 1.778. Goes from 0.1 to 10.
- **Fit**: Fill: the picture covers the wall and its edges are cut off to match the wall's shape. Stretch: the whole picture is squeezed into the wall's shape. Choices: Fill; Stretch. Starts as Fill.
- **Picture size**: Long side of the picture sent to the screens. Bigger is sharper and needs a faster network. Choices: 1280 px; 1920 px; 2560 px; 3840 px. Starts as 1920 px.
- **Routing**: How the picture reaches the screens. Automatic: this computer sends to every screen until there are more than the number below, then screens pass the picture on to each other. Direct: this computer sends to every screen. Pass along: always let screens pass it on (needs more screens than the number below). Choices: Automatic; Direct only; Pass along. Starts as Automatic.
- **Direct feeds**: How many screens get the picture straight from this computer; the others get it from a screen next to them. Fewer is easier on this computer and its network. Starts at 4. Goes from 1 to 16.
- **Relay address**: Your relay (set up once, free). Text.
- **Room**: Text.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Touches](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Wall picture](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Screen Touch](screen-touch.md)
- [Projection Map](projection-map.md)
- [Marker Camera](marker-camera.md)
- [Crowd Cameras](crowd-cameras.md)

## See it working

These templates use it. Open one and press play.

- **Screen Wall** (template): One picture across separate screens (phones, tablets, a monitor). Three example screens are placed: select Screen Wall and drop a photo of yours.
- **Touch the wall** (template): Touch any phone, tablet or monitor of a Screen Wall and a ring follows your finger across all the screens. Scan the code on each screen, then touch one.
