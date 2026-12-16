# Test Pattern

_Generate_

Makes a chart for setting up a projector or a screen. The Alignment Grid shows whether the picture is cropped, stretched or crooked.

## How to use

1. It already shows the Alignment Grid on its own. To match another picture's size, wire that picture into Size from.
2. Pick a Pattern: Alignment Grid for position and shape, Color Bars for color, Grey Ramp for brightness, Pixel Check for focus and scaling.
3. Wire it into Output (or Corner Pin first) and open the Output window on the projector.

## In more detail

A chart for setting up a projector or a screen: alignment grid, color bars, grey ramp, full white or a pixel check.

## Settings

- **Pattern**: Alignment Grid: lines from the centre, circle, diagonals and a 1 pixel outline at the very edge. Color Bars: 8 bars at full strength. Grey Ramp: smooth above, 16 steps below. Pixel Check: single-pixel checkerboard and lines, to judge focus and scaling. Choices: Alignment Grid; Color Bars; Grey Ramp; Full White; Pixel Check. Starts as Alignment Grid.
- **Cell**: Distance between grid lines, counted from the centre. Starts at 120 pixels. Goes from 8 to 1000.
- **Line**: Thickness of the grid lines. The centre cross is twice as thick. Starts at 2 pixels. Goes from 1 to 40.
- **Line Color**: Color of the grid lines. A color, starting at #ffffff.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Corner Pin](corner-pin.md)
- [Edge Blend](edge-blend.md)
- [Pattern](pattern.md)

## See it working

These templates use it. Open one and press play.

- **Projection Mapping** (template): Line a picture up with a wall or an object. Open the Output window on the projector, then drag the four corners on the picture.
- **Projection Map: three surfaces** (template): One projector, three things to light: the left, middle and right third of a picture, each placed on its own surface. Select the Projection Map and drag the corners onto your surfaces.
- **Mesh Warp 3D: fold a picture** (template): A picture on a sheet of points that already folds over itself. Select the Mesh Warp 3D, drag a point, then turn on Orbit view to look at the fold from the side and pull points in depth.
