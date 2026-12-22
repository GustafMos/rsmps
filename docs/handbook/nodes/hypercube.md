# Hypercube

_Generate_

A cube of 3, 4, 5 or 6 dimensions (cube, tesseract, penteract, hexeract) as a glowing wireframe, turning in its higher dimensions so it folds through itself.

## How to use

1. It already works on its own. To feed it, wire a picture into Picture.
2. Change Dimensions, Motion and Speed in the panel until it looks right. Dimensions: Each extra dimension doubles the corners: a 5D cube has 32 corners and 80 edges.
3. Use the Image output: wire it into the next effect, or into Output to see the result.
4. To turn around it, drag on the picture with the middle mouse button. On a phone, press Orbit view, then drag.

## In more detail

A cube of 3, 4, 5 or 6 dimensions (cube, tesseract, penteract, hexeract) as a glowing wireframe, turning in its higher dimensions so it folds through itself. Wire a picture in to put it behind the lines or on the faces of one of its cubes.

## Settings

- **Dimensions**: Each extra dimension doubles the corners: a 5D cube has 32 corners and 80 edges. Choices: 3D cube; 4D tesseract; 5D penteract; 6D hexeract. Starts as 4D tesseract.
- **Motion**: Choices: Slow tumble; Inside out; Through itself; Chaos; Custom. Starts as Slow tumble.
- **Speed**: Multiplies every turn. Whole numbers only, so the loop joins up. 0 = still. Starts at 1. Goes from 0 to 8, whole numbers only.
- **3D turn** _(advanced)_: Whole turns per loop, like a cube on a turntable. Starts at 1. Goes from -8 to 8, whole numbers only.
- **3D tumble** _(advanced)_: Whole turns per loop, head over heels. Starts at 0. Goes from -8 to 8, whole numbers only.
- **4D fold** _(advanced)_: Whole turns per loop through the fourth dimension: the inner cube swaps places with the outer one. Starts at 1. Goes from -8 to 8, whole numbers only.
- **5D fold** _(advanced)_: Whole turns per loop through the fifth dimension. Starts at 0. Goes from -8 to 8, whole numbers only.
- **6D fold** _(advanced)_: Whole turns per loop through the sixth dimension. Starts at 0. Goes from -8 to 8, whole numbers only.
- **Tilt**: Leaning toward or away from you. Starts at 18 degrees. Goes from -180 to 180.
- **Turn**: Turned left or right. Starts at 24 degrees. Goes from -180 to 180.
- **Fold angle** _(advanced)_: A fixed turn into the higher dimensions. At 0 the higher cubes sit exactly inside each other. Starts at 20 degrees. Goes from -180 to 180.
- **Hand sway** _(advanced)_: The shape wanders by up to this much, as if held in the hand. Starts at 0 degrees. Goes from 0 to 45.
- **Sway speed** _(advanced)_: Starts at 0.3. Goes from 0.02 to 4.
- **Depth** _(advanced)_: How strong the perspective is each time a dimension is flattened. 0 = none (the cubes overlap exactly), 1 = extreme. Starts at 0.4. Goes from 0 to 1.
- **Size**: Share of the picture height the shape fills at its largest moment in the loop. Starts at 0.92. Goes from 0.05 to 3.
- **Position** _(advanced)_: From the middle, in shares of the picture height. Two numbers, starting at 0 and 0. Each goes from -1 to 1.
- **Line thickness**: Share of the picture height. Starts at 0.005. Goes from 0.001 to 0.05.
- **Near lines fatter** _(advanced)_: Lines near the eye are drawn thicker and brighter, far ones thinner. 0 = all the same. Starts at 0.6. Goes from 0 to 1.5.
- **Corner dots** _(advanced)_: Size of the dot on every corner, in line thicknesses. 0 = none. Starts at 2. Goes from 0 to 8.
- **Glow**: Starts at 0.7. Goes from 0 to 3.
- **Glow size** _(advanced)_: Share of the picture height. Starts at 0.02. Goes from 0.002 to 0.2.
- **Faces** _(advanced)_: Fills every square face with a little light. Where many overlap it gets brighter, like stacked glass. Starts at 0.12. Goes from 0 to 1.
- **Color**: By dimension: edges that run along the fourth, fifth and sixth direction get their own colour, so the eye can tell the cubes apart. Choices: By dimension; By depth; One color. Starts as By dimension.
- **Line color**: A color, starting at #59d9ff.
- **Far color** _(advanced)_: A color, starting at #bf33ff.
- **4th dimension** _(advanced)_: A color, starting at #ff4dbf.
- **5th dimension** _(advanced)_: A color, starting at #ffc740.
- **6th dimension** _(advanced)_: A color, starting at #73ff80.
- **White core** _(advanced)_: How white the middle of each line is. Starts at 0.2. Goes from 0 to 1.
- **Background**: Lower its alpha to 0 to put the shape over another picture. A color, starting at #05050d.
- **Wired picture**: Where the picture wired into Picture goes. A cube inside the shape carries it on its six faces. Choices: On the inner cube; On the outer cube; Behind the lines. Starts as On the inner cube.
- **Picture opacity** _(advanced)_: Starts at 0.85. Goes from 0 to 1.

## Wires in

- [Picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Fractal](fractal.md)
- [Mandelbulb](mandelbulb.md)
- [Pattern](pattern.md)
