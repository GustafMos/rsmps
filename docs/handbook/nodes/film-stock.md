# Film Emulation

_Color_

The colour and contrast of film: negative, cinema, slide and black-and-white stocks, plus processing accidents and stocks that see colour wrong.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Stock, Exposure stops and Contrast in the panel until it looks right. Exposure stops: Over- or underexpose the film. Negative film takes overexposure well: plus 1 or 2 gives the pale, creamy look.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

The colour and contrast of film: negative, cinema, slide and black-and-white stocks, plus processing accidents and stocks that see colour wrong. Built from a model of how film layers answer light, so highlights roll off and colours get dense the way film does.

## Settings

- **Stock**: Choices: Portrait negative 400; Vivid negative 100; Golden consumer 200; Cool green negative 400; Cinema tungsten 500; Cinema daylight 250; Vivid slide; Classic slide; Bleach bypass; Cross processed; Expired film; Redscale; Purple shift; Infrared color; B&W classic 400; B&W fine 100; B&W hard; B&W red filter. Starts as Portrait negative 400.
- **Exposure stops**: Over- or underexpose the film. Negative film takes overexposure well: plus 1 or 2 gives the pale, creamy look. Starts at 0. Goes from -4 to 4.
- **Contrast**: Multiplies the contrast of the stock. Above 1 is like pushing the film in development. Starts at 1. Goes from 0.4 to 2.
- **Saturation**: Multiplies the colour of the stock, as dye density: more colour is also darker, richer colour. Starts at 1. Goes from 0 to 2.
- **Fade**: Lifts the blacks, like an old or thin print. Starts at 0. Goes from 0 to 1.
- **Strength**: Mixes the film look with the original picture. Starts at 1. Goes from 0 to 1.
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

- [Invert](invert.md)
- [Threshold](threshold.md)

## See it working

These templates use it. Open one and press play.

- **Super 8 home movie** (template): Warm consumer film, a wide red halo, heavy grain, dust, an unsteady gate at 18 frames a second, a held camera and light leaks. Put your clip in place of the first node.
- **16mm documentary** (template): Black-and-white 16mm from the shoulder: classic 400 stock, a white halo, visible grain, a nervous camera and a gate that never sits still.
- **35mm cinema** (template): The quiet version: cinema daylight stock, the thin halo of 35mm, fine grain, a camera breathing on its tripod and a gate that is almost steady.
