# Scatter

_Transform_

Drops copies of a picture over the frame: where a mask is bright (the brighter, the denser), over the whole frame when no mask is wired, or onto tracked regions when Regions is wired.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Where (mask) and regions into Regions (optional).
3. Change Output size, Points and Copy size in the panel until it looks right. Points: Candidate positions at full density. A mask keeps only the share its brightness allows.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Drops copies of a picture over the frame: where a mask is bright (the brighter, the denser), over the whole frame when no mask is wired, or onto tracked regions when Regions is wired. Placement is deterministic from the seed and evenly spread. Each copy can vary in size, turn, hue and brightness.

## Settings

- **Output size**: Choices: Project canvas; Same as input. Starts as Project canvas.
- **Points**: Candidate positions at full density. A mask keeps only the share its brightness allows. Starts at 200. At least 1.
- **Copy size**: Longest side of a copy as a fraction of the frame’s shorter side. Starts at 0.08 of the picture size (0 to 1). Goes from 0.002 to 2.
- **Density**: Overall share of the points that get a copy (multiplies the mask). Starts at 1. Goes from 0 to 1.
- **Looseness**: 0 = a tidy grid, 1 = as random as an even spread allows. Starts at 0.8. Goes from 0 to 1.
- **Size by mask**: Smaller where the mask is dim. A switch, off to start with.
- **Fit to regions**: Regions: size each copy to its region’s box. Off = every copy has Copy size. A switch, on to start with.
- **Region fill**: Share of the region’s longest side a copy covers. Starts at 1. Goes from 0.1 to 4.
- **Random size**: Starts at 0.3. Goes from 0 to 0.95.
- **Rotation var**: Random rotation, plus or minus. Starts at 180 degrees. Goes from 0 to 180.
- **Hue variation**: Random hue, plus or minus. Starts at 0 degrees. Goes from 0 to 180.
- **Random brightness**: Starts at 0. Goes from 0 to 1.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Where (mask)](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Regions](../wires/regions.md) _(optional)_: Areas found in the picture (such as faces or objects), each with a box.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Array](array.md)
