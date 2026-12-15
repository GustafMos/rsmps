# Halation

_Filter_

The red-orange glow film makes around bright lights: light that passes through the film, bounces off its back and exposes it again.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Look, Strength and Light returned in the panel until it looks right. Strength: Multiplies the look. 1 = as the look is made.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

The red-orange glow film makes around bright lights: light that passes through the film, bounces off its back and exposes it again. The default is modelled on 35mm film; the other looks go from small-gauge film to anything but realistic.

## Settings

- **Look**: The film looks are modelled on real film: the halo has a fixed size on the film, so it looks larger on a smaller gauge. The ones after them are not realistic at all. Custom shows every control. Choices: 35mm film; 16mm film; Super 8; 65mm film; No backing layer; Black and white film; Neon city; Blood moon; Toxic; Ice; Fever dream; Meltdown; Custom. Starts as 35mm film.
- **Strength**: Multiplies the look. 1 = as the look is made. Starts at 1. Goes from 0 to 4.
- **Light returned**: How much of the light comes back from the back of the film. Film with an anti-halation layer: about 0.3. Without one: 1. Starts at 0.3. Goes from 0 to 8.
- **Spread %**: Radius of the halo as a percent of the picture width. 35mm: about 0.6. 16mm: 1.2. Super 8: 2.2. Starts at 0.6. Goes from 0.05 to 15.
- **Highlight stops**: How many stops brighter than white the clipped lights are taken to be. Higher: only real lights glow, and they glow more. Starts at 3. Goes from 0 to 8.
- **Wide share**: Share of the light in the wide, faint second halo. Starts at 0.3. Goes from 0 to 1.
- **Halo color**: How the returning light exposes red, green and blue. Colour film: strong red, weak green, almost no blue. A color, starting at #ff380a.
- **Halo only**: Shows the halo without the picture. A switch, off to start with.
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

- [Bloom](bloom.md)
- [Datamosh Span](datamosh.md)
- [Codec Datamosh](datamosh-real.md)

## See it working

These templates use it. Open one and press play.

- **Super 8 home movie** (template): Warm consumer film, a wide red halo, heavy grain, dust, an unsteady gate at 18 frames a second, a held camera and light leaks. Put your clip in place of the first node.
- **16mm documentary** (template): Black-and-white 16mm from the shoulder: classic 400 stock, a white halo, visible grain, a nervous camera and a gate that never sits still.
- **35mm cinema** (template): The quiet version: cinema daylight stock, the thin halo of 35mm, fine grain, a camera breathing on its tripod and a gate that is almost steady.
