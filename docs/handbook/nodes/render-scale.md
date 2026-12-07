# Render Scale

_Transform_

Renders everything before it at a lower resolution, then enlarges the result back to the full frame: the grainy, soft look of the low-resolution playback preview, kept in the export.

## How to use

1. Wire a picture into Image.
2. Change Render at, Enlarge with and Match preview in the panel until it looks right.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Renders everything before it at a lower resolution, then enlarges the result back to the full frame: the grainy, soft look of the low-resolution playback preview, kept in the export. Everything upstream gets cheaper (about scale squared) and a 4K project stays 4K.

## Settings

- **Render at**: The share of the full resolution the picture before this node is rendered at. Presets: 100, 75, 50, 33, 25, 12.5 (any number works; the engine goes down to 5 %). 100 does nothing. Starts at 25 percent. Goes from 5 to 100.
- **Enlarge with**: Smooth is the enlarging the viewer does to the playback preview (bilinear), so with the same percentage the export looks like that preview. Sharp pixels is nearest-neighbor (what the viewer shows when zoomed to 100 % or more). Choices: Smooth; Sharp pixels; Soft. Starts as Smooth.
- **Match preview**: Follow the preview scale while playing. On: while the player is already rendering coarser than "Render at" (a playback proxy), this node does not go finer than that, so playback stays fast. Off: always exactly "Render at", even during playback. Paused and in exports the project is at 100 %, so the result is the same either way. A switch, on to start with.
- **Mix**: 1 = only the low-resolution look. Below 1 it is blended with the true full-resolution picture, which then has to be rendered as well (slower). Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Resize](resize.md)
- [Transform](transform.md)
