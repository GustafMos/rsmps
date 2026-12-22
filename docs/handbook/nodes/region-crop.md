# Crop To Region

_Detect & Track_

Cuts the picture down to one region and keeps it at a fixed size, like a camera that follows one thing.

## How to use

1. Wire your picture into Picture.
2. Wire regions into Regions (boxes), through Track so the box moves smoothly.
3. Choose which region with Region number or Or region with id.

## Needs to be wired

- **Picture** _(needed)_: The picture to cut from.
- **Regions (boxes)** _(needed)_: The boxes to cut out.

## In more detail

Cuts the image down to one region and outputs it at a fixed size: a "follow cam" that stays on a tracked subject, or a way to extract a subject as its own picture. Put Track before it for smooth movement.

## Settings

- **Region number**: 0 = the first region in the list. Starts at 0. Goes from 0 to 63, whole numbers only.
- **Or region with id**: -1 = use the region number instead. Starts at -1. At least -1.
- **Output width**: In pixels. Starts at 256. Goes from 1 to 4096, whole numbers only.
- **Output height**: Starts at 256. Goes from 1 to 4096, whole numbers only.
- **Padding**: Fraction of the region size added on each side. Starts at 0.15. Goes from 0 to 3.
- **Keep in frame**: Slides the window back when it would leave the picture. A switch, on to start with.
- **When missing**: What to do if the region is missing. Choices: Show the whole frame; Transparent. Starts as Show the whole frame.

## Wires in

- [Picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Regions (boxes)](../wires/regions.md) _(needed)_: Areas found in the picture (such as faces or objects), each with a box.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Tracker](track.md)
- [Blob Tracker](detect-blobs.md)
- [Filter Regions](region-filter.md)
