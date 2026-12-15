# Depth Slice

_Composite_

Splits one image into 2-4 depth layers with their hidden parts filled in, ready for Parallax.

## How to use

1. Wire a picture into Image.
2. You can also wire a picture into Depth map (white = near) (optional). A picture that carries a Depth layer (Attach Layer) is used without wiring it.
3. Change Layers, Split by and Invert depth in the panel until it looks right. Invert depth: Use when the connected map has black = near.
4. Its outputs are Layer 1 (back), Layer 2, Layer 3, Layer 4 (front) and Depth: wire the ones you need into the nodes that use them.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Splits one image into 2-4 depth layers with their hidden parts filled in, ready for Parallax. Uses a depth map when connected, otherwise a simple cue heuristic (position, sharpness, saturation, brightness).

## Settings

- **Layers**: Starts at 3. Goes from 2 to 4, whole numbers only.
- **Split by**: Choices: Balanced; Even depth ranges. Starts as Balanced.
- **Invert depth**: Use when the connected map has black = near. A switch, off to start with.
- **Lower = nearer**: Starts at 1. Goes from -1 to 1.
- **Detailed = nearer**: Starts at 0.3. Goes from -1 to 1.
- **Saturated = nearer**: Starts at 0.25. Goes from -1 to 1.
- **Brighter = nearer**: Negative: darker is nearer (hazy distance). Starts at 0. Goes from -1 to 1.
- **Boundary softness**: Depth range over which neighboring slices cross-fade. Starts at 0.02. Goes from 0 to 0.2.
- **Grow holes**: How far past a nearer slice the fill starts. Starts at 3 pixels. Goes from 0 to 100.
- **Fill smoothness**: Starts at 0.5. Goes from 0 to 1.
- **Fill texture**: Starts at 0.6. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Depth map (white = near)](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Layer 1 (back)](../wires/image.md): A picture (one frame of a picture or video).
- [Layer 2](../wires/image.md): A picture (one frame of a picture or video).
- [Layer 3](../wires/image.md): A picture (one frame of a picture or video).
- [Layer 4 (front)](../wires/image.md): A picture (one frame of a picture or video).
- [Depth](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Connect next

- [Depth from Picture](depth-estimate.md)
- [Parallax](parallax.md)
- [Split Layers](split-layers.md)
