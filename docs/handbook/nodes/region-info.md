# Region Info

_Detect & Track_

Reads numbers (position, size, id, count) from one region, so they can drive any setting.

## How to use

1. Wire regions into Regions to read.
2. Choose which region: by number, or by id.
3. Wire an output such as Center X into any number setting of another node.

## Needs to be wired

- **Regions to read** _(needed)_: The regions to read numbers from.

## In more detail

Reads numbers from one region: center position, size, score, id and how many regions there are. Wire them into any number setting (every number setting has a socket) so tracked positions can drive any effect.

## Settings

- **Region number**: 0 = the first region in the list. Starts at 0. Goes from 0 to 63, whole numbers only.
- **Or region with id**: -1 = use the region number instead. Starts at -1. At least -1.
- **Fallback value**: Used for position, size and score when the region does not exist. Starts at 0. Goes from -1000 to 1000.

## Wires in

- [Regions to read](../wires/regions.md) _(needed)_: Areas found in the picture (such as faces or objects), each with a box.

## Wires out

- [Center X](../wires/number.md): A single number.
- [Center Y](../wires/number.md): A single number.
- [Width](../wires/number.md): A single number.
- [Height](../wires/number.md): A single number.
- [Score](../wires/number.md): A single number.
- [Id](../wires/number.md): A single number.
- [Count](../wires/number.md): A single number.
- [Center XY](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Size XY](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.

## Connect next

- [Tracker](track.md)
- [Blob Tracker](detect-blobs.md)
