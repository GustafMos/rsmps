# Glass

_Filter_

A piece of glass in front of the picture, with light followed through it: tilted strips, reeded glass, a prism, a sphere, a diamond and more.

## How to use

1. Wire a picture into Image.
2. You can also wire a mask into Mask (optional).
3. Change Shape, Size and Position in the panel until it looks right. Size: 1 reaches from top to bottom of the picture.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

A piece of glass in front of the picture, with light followed through it: tilted strips, reeded glass, a prism, a sphere, a diamond and more. It bends the picture, splits it into colours at the edges, mirrors and glints, and can turn, spin and sway as if hand held.

## Settings

- **Shape**: Choices: Tilted strips; Reeded glass; Prism; Sphere; Cube; Diamond; Long crystal; Lens; Ring; Cylinder; Hexagon bar; Flat pane; Wavy pane; Pyramid. Starts as Tilted strips.
- **Size**: 1 reaches from top to bottom of the picture. Starts at 0.8. Goes from 0.05 to 3.
- **Position**: Two numbers, starting at 0.5 and 0.5 of the picture size (0 to 1). Each goes from -0.5 to 1.5.
- **Strips** _(advanced)_: Starts at 7. Goes from 1 to 40, whole numbers only.
- **Strip angle** _(advanced)_: How far each strip is turned on its own axis (for the wavy pane: how much the waves wander). Starts at 25 degrees. Goes from -80 to 80.
- **Wedge** _(advanced)_: How much each strip is a thin prism: thicker at one edge. 0 = flat strips that only nudge the picture. More throws the picture further aside and splits its colours more. Starts at 16 degrees. Goes from 0 to 40.
- **Thickness** _(advanced)_: Starts at 0.16. Goes from 0.01 to 0.6.
- **Tilt**: Leaning toward or away from you. Starts at 8 degrees. Goes from -180 to 180.
- **Turn**: Turning left or right. Starts at -18 degrees. Goes from -180 to 180.
- **Roll**: Turning like a steering wheel. Starts at 4 degrees. Goes from -180 to 180.
- **Spin tilt** _(advanced)_: Whole turns per loop. Starts at 0. Goes from -8 to 8, whole numbers only.
- **Spin turn** _(advanced)_: Whole turns per loop. Starts at 0. Goes from -8 to 8, whole numbers only.
- **Spin roll** _(advanced)_: Whole turns per loop. Starts at 0. Goes from -8 to 8, whole numbers only.
- **Hand sway** _(advanced)_: The glass wanders by up to this much, like a piece held in the hand in front of the lens. Starts at 8 degrees. Goes from 0 to 90.
- **Sway speed** _(advanced)_: Starts at 0.3. Goes from 0.05 to 4.
- **Hand drift** _(advanced)_: The glass also moves about by this share of the picture. Starts at 0.03. Goes from 0 to 0.5.
- **Bending**: How strongly the glass bends light. Water 1.33, window glass 1.5, diamond 2.4. 1 = no bending. Starts at 1.5. Goes from 1 to 2.6.
- **Color split**: How differently red and blue bend: the rainbow fringes. Starts at 0.07. Goes from 0 to 0.4.
- **Picture distance** _(advanced)_: How far behind the glass the picture stands. Further = the glass throws the picture further aside. Starts at 2. Goes from 0.05 to 6.
- **Reflection** _(advanced)_: Starts at 1. Goes from 0 to 4.
- **Glint** _(advanced)_: Starts at 0.5. Goes from 0 to 3.
- **Frosted**: Starts at 0. Goes from 0 to 1.
- **Glass color**: A color, starting at #ffffff.
- **Edges** _(advanced)_: Rays followed per pixel. One is fastest but the edges of the glass sparkle; four or nine make them clean and cost that many times more. Choices: Fast, 1 ray; Smooth, 4 rays; Best, 9 rays. Starts as Smooth, 4 rays.
- **Seed** _(advanced)_: Another number, another sway. Starts at 1. Goes from 0 to 999, whole numbers only.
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

- [Displace](displace-map.md)
- [Liquid Warp](liquid-warp.md)
- [Style Melt](style-melt.md)
