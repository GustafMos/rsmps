# Gate Weave

_Stylize_

The unsteadiness of film in a camera or projector: slow drift along the film, a small jump every frame, a trace of tilt, exposure that wavers, and on worn machines a frame that slips.

## How to use

1. Wire a picture into Image.
2. Change Look, Strength and Drift % in the panel until it looks right. Strength: Multiplies the movement.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

The unsteadiness of film in a camera or projector: slow drift along the film, a small jump every frame, a trace of tilt, exposure that wavers, and on worn machines a frame that slips and shows the frame line. Moves once per film frame, as film does.

## Settings

- **Look**: A good 35mm camera is almost steady; the smaller the film and the older the machine, the more it moves. Custom shows every control. Choices: 35mm camera; 35mm projector; 16mm; Super 8; Worn projector; Hand cranked; Losing the loop; Custom. Starts as 16mm.
- **Strength**: Multiplies the movement. Starts at 1. Goes from 0 to 6.
- **Drift %**: Slow wander, percent of the picture width. Mostly up and down. Starts at 0.14. Goes from 0 to 4.
- **Frame jump %**: How far each frame lands from the last one. Starts at 0.07. Goes from 0 to 4.
- **Tilt**: Starts at 0.03 degrees. Goes from 0 to 3.
- **Slips**: Chance per frame that the film slips out of place and the frame line shows. Starts at 0. Goes from 0 to 0.5.
- **Exposure swing**: Starts at 0.03. Goes from 0 to 1.
- **Film speed**: The film moves once per film frame. Super 8 runs at 18, silent film at about 16. Choices: Project frame rate; 24 frames a second; 18 frames a second; 16 frames a second; 12 frames a second. Starts as Project frame rate.
- **Edges**: What happens where the moved picture does not reach the frame. Choices: Zoom in to fill; Mirror the edge; Repeat the edge; Transparent. Starts as Zoom in to fill.
- **Seed**: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Red**: A switch, on to start with.
- **Green**: A switch, on to start with.
- **Blue**: A switch, on to start with.
- **Alpha**: A switch, on to start with.
- **Brightness from**: 0 to 1 = everything. 0 to 0.3 = only the shadows. 0.7 to 1 = only the highlights. Starts at 0. Goes from 0 to 1.
- **Brightness to**: 0 to 1 = everything. 0 to 0.3 = only the shadows. Starts at 1. Goes from 0 to 1.
- **Softness**: How gently the edge of the brightness range fades. Starts at 0.05. Goes from 0 to 0.5.
- **Invert**: Flip what is affected: the brightness range and the mask. A switch, off to start with.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Film Gauge](film-gauge.md)
- [Light Leak](light-leak.md)
- [Analog Video](analog-video.md)

## See it working

These templates use it. Open one and press play.

- **Super 8 home movie** (template): Warm consumer film, a wide red halo, heavy grain, dust, an unsteady gate at 18 frames a second, a held camera and light leaks. Put your clip in place of the first node.
- **16mm documentary** (template): Black-and-white 16mm from the shoulder: classic 400 stock, a white halo, visible grain, a nervous camera and a gate that never sits still.
- **35mm cinema** (template): The quiet version: cinema daylight stock, the thin halo of 35mm, fine grain, a camera breathing on its tripod and a gate that is almost steady.
