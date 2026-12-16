# Tracker

_Detect & Track_

Makes each region keep the same id from frame to frame, so one thing stays one thing (and its box moves smoothly).

## How to use

1. Wire the Regions of a Detect node into Regions to follow.
2. Wire Tracked regions into Effects On Regions, Region Overlay or any other region node.
3. For a long clip press Analyze clip once so it is instant and the same in the export.

## Needs to be wired

- **Regions to follow** _(needed)_: The regions to follow: they come from a Detect node.

## In more detail

Gives every detected region a stable id that follows it from frame to frame, with optional smoothing and hold-over when a detection blinks out. In Live projects ids last from the start of the run; otherwise they are stable within a look-back window.

## Settings

- **Look-back**: Extra frames looked at before the start of the id window, so matching and smoothing are warmed up. Starts at 8. Goes from 1 to 60, whole numbers only.
- **Keep ids**: How long an object keeps the same id. Longer is steadier but evaluates more frames per render. Starts at 120. Goes from 0 to 2000, whole numbers only.
- **Max move**: Fraction of the frame an object may travel between frames and still be the same object. Starts at 0.12 of the picture size (0 to 1). Goes from 0.005 to 1.
- **Smoothing**: 0 follows the detections exactly; higher values calm jitter but lag a little. Starts at 0.35. Goes from 0 to 0.95.
- **Hold**: Keep showing a region this long after its detection disappears, fading its score. Starts at 4. Goes from 0 to 60, whole numbers only.
- **Match labels**: Only match detections with the same label. A switch, on to start with.

## Wires in

- [Regions to follow](../wires/regions.md) _(needed)_: Areas found in the picture (such as faces or objects), each with a box.

## Wires out

- [Tracked regions](../wires/regions.md): Areas found in the picture (such as faces or objects), each with a box.

## Connect next

- [Detect Motion](detect-motion.md)
- [Blob Tracker](detect-blobs.md)
- [Effects On Regions](region-fx.md)

## See it working

These templates use it. Open one and press play.

- **Different effects on tracked regions** (template): Finds bright spots in your clip, follows them, and gives each one its own look: pixelated, inverted, and so on. Change Give effects to share them out another way.
- **Every thing its own look** (template): Colorful shapes drift across a dark picture and every one gets its own effect and a name tag, even as it moves. Swap the shapes for a camera or video to do it to real things.
- **Boxes on moving things** (template): Finds everything that moves in your clip and draws a numbered box on it. Works best with a steady camera.
