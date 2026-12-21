# Media Timeline

_Time_

A small video editor: arranges the clips you wire into it on tracks and gives you one picture and one sound.

## How to use

1. Wire your video clips into Clips and your sounds into Sounds. Each new wire goes on the end.
2. Arrange, trim, fade and layer them in the editor (Open editor).
3. For your own transition, build it from Outgoing, Incoming and Progress and wire the result into Transitions.
4. Wire Image and Sound into your output.

## Needs to be wired

- **Clips** _(needed)_: The video clips to arrange.

## In more detail

A small video editor: arrange the clips wired into it on tracks (trim, move, fade, cross-dissolve) and get one picture and one sound out. Can set the length of the whole project.

## Settings

- **Edit**: The clips on the tracks. Edited in the editor (Open editor in the inspector).
- **Set project length**: The whole project (playback and export) becomes exactly as long as this edit. A switch, off to start with.
- **Fit to loop**: Rounds the project length to the nearest whole number of loops, so repeating things end cleanly. Needs a Loop length that is different from the project length. A switch, off to start with.
- **Clip fit**: Choices: Fit inside; Fill; Stretch. Starts as Fit inside.
- **Background**: Shown where no clip covers the frame. Transparent by default. Wire a picture to paint it pixel by pixel. A color, starting at #000000.

## Wires in

- [Clips](../wires/image.md) _(optional)_: A picture (one frame of a picture or video). Takes several wires.
- [Sounds](../wires/audio.md) _(optional)_: Sound. Takes several wires.
- [Transitions](../wires/image.md) _(optional)_: A picture (one frame of a picture or video). Takes several wires.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Sound](../wires/audio.md): Sound.
- [Outgoing](../wires/image.md): A picture (one frame of a picture or video).
- [Incoming](../wires/image.md): A picture (one frame of a picture or video).
- [Progress](../wires/number.md): A single number.

## Connect next

- [Media In](media-in.md)
- [Output](image-out.md)

## See it working

These templates use it. Open one and press play.

- **Cut with a custom transition** (template): Two clips on a Media Timeline with an iris transition on the cut, built in its own frame. Put your clips in place of the two pictures.
