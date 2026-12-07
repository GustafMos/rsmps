# Despeckle

_Filter_

Removes isolated dust and specks from a cleaned drawing while leaving connected line art alone. A mark is a speck when it is no bigger than the size below and has no other ink nearby.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Largest speck, Ink threshold and Light pinholes in the panel until it looks right. Largest speck: Marks up to this wide are removed when nothing else is around them.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Largest speck**: Marks up to this wide are removed when nothing else is around them. Starts at 4 pixels. Goes from 0.5 to 60.
- **Ink threshold**: How dark a pixel must be to count as a mark. Starts at 0.3. Goes from 0.02 to 0.95.
- **Light pinholes**: Small paper-colored holes inside dark areas are filled in. A switch, off to start with.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Compression Artifacts](compression-artifacts.md)
- [Depth Scan](depth-scan.md)
- [Noise Displace](displace.md)

## See it working

These templates use it. Open one and press play.

- **Scanned drawing cleanup** (template): Photos or scans of pencil drawings: remove the paper, keep the line.
