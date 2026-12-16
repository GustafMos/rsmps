# Light Leak

_Stylize_

Warm glows that creep in from the edges, like light reaching the film through a leaky camera back or at the end of a roll. They wander, swell and fade, and repeat with the loop.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Look, Strength and Brightness in the panel until it looks right. Look: Custom shows every control.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Look**: Custom shows every control. Choices: Subtle warm; Warm leak; Red burn; End of the roll; Cool blue; Prism; Flash frames; Custom. Starts as Warm leak.
- **Strength**: Starts at 1. Goes from 0 to 4.
- **Brightness**: Starts at 0.75. Goes from 0 to 4.
- **Size**: Share of the picture width. Starts at 0.4. Goes from 0.05 to 2.
- **Swells per loop**: Starts at 3. Goes from 0 to 24, whole numbers only.
- **Leaks**: Starts at 3. Goes from 1 to 4, whole numbers only.
- **Time visible**: 1 = always there. Low values give short flashes. Starts at 0.7. Goes from 0.05 to 1.
- **Core color**: A color, starting at #ffd980.
- **Outer color**: A color, starting at #ff4d0d.
- **Animated**: A switch, on to start with.
- **Leak only**: Shows the light without the picture. A switch, off to start with.
- **Seed**: Another number, other leaks. Starts at 1. Goes from 0 to 9999, whole numbers only.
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
- [Gate Weave](gate-weave.md)
- [Film Grain](grain.md)

## See it working

These templates use it. Open one and press play.

- **Super 8 home movie** (template): Warm consumer film, a wide red halo, heavy grain, dust, an unsteady gate at 18 frames a second, a held camera and light leaks. Put your clip in place of the first node.
