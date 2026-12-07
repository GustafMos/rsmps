# Media Timeline

_Time_

A small video editor: arranges the clips you wire into it on tracks and gives you one picture and one sound.

## How to use

1. Wire your video clips into Clips and your sounds into Sounds. Each new wire goes on the end.
2. Arrange, trim, fade and layer them in the strip under the graph.
3. Wire Image and Sound into your output.

## Needs to be wired

- **Clips** _(needed)_: The video clips to arrange.

## In more detail

A small video editor: arrange the clips wired into it on tracks (trim, move, fade, cross-dissolve) and get one picture and one sound out. Can set the length of the whole project.

## Settings

- **Edit**: The clips on the tracks. Edited in the strip under the graph (open it from the inspector).
- **Set project length**: The whole project (playback and export) becomes exactly as long as this edit. A switch, off to start with.
- **Clip fit**: Choices: Fit inside; Fill; Stretch. Starts as Fit inside.
- **Background**: Shown where no clip covers the frame. Transparent by default. Wire a picture to paint it pixel by pixel. A color, starting at #000000.

## Wires in

- [Clips](../wires/image.md) _(optional)_: A picture (one frame of a picture or video). Takes several wires.
- [Sounds](../wires/audio.md) _(optional)_: Sound. Takes several wires.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Sound](../wires/audio.md): Sound.

## Connect next

- [Media In](media-in.md)
- [Output](image-out.md)
