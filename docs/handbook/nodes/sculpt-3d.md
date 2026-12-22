# Sculpt 3D

_Generate_

Lets you shape a 3D Model like clay by dragging on the picture. Every stroke is saved, so you can undo it or carry on later.

## How to use

1. Wire a 3D Model in (for example a 3D Object set to Sphere) and select this node. The picture is the clay.
2. Drag on the picture to sculpt. Pick a Brush: Draw raises, Dig lowers, Inflate puffs up, Grab drags a piece along, Smooth evens out, Flatten levels, Pinch makes a crease, Clay builds up. Brush size and Strength change how big and how strong.
3. To turn the clay around, press Move view on the picture (on a phone, one finger then turns it; two fingers always zoom). Press Sculpt to go back to shaping. Hold Shift on a keyboard to push the opposite way.
4. Mirror makes the left and right (or front and back) halves match. Detail adds points so a plain cube or sphere has enough to push around. Undo stroke takes back the last stroke; Clear all starts the clay again.

## Needs to be wired

- **3D Model** _(needed)_: Wire a 3D Model in.

## In more detail

Sculpt a 3D Model like digital clay: push, pull, inflate, smooth and pinch it by dragging on the picture. Works with a finger, a mouse or a pen.

## Settings

- **Strokes**: Set it in the panel and watch what changes.
- **Brush**: What the brush does where you drag. The next stroke uses it; earlier strokes keep theirs. Choices: Draw; Clay; Inflate; Grab; Smooth; Flatten; Pinch; Dig. Starts as Draw.
- **Brush size**: How wide the brush is, compared with the size of the model. Starts at 0.12. Goes from 0.02 to 0.5.
- **Strength**: How much each stroke does. Low = gentle, build it up slowly. Starts at 0.5. Goes from 0 to 1.
- **Mirror**: Every stroke is also made on the other side, so both halves match. Choices: Off; Left-right; Front-back. Starts as Off.
- **Detail**: How many times the model is cut into finer triangles before sculpting. More = finer shapes but slower. Changing it keeps your strokes. Starts at 2. Goes from 0 to 3, whole numbers only.
- **Brush edge** _(advanced)_: Soft fades out gently at the rim; hard works almost fully up to the rim. Choices: Soft; Hard. Starts as Soft.
- **Turn view** _(advanced)_: Turns the picture around the clay. The Move view button on the picture changes it by dragging. Starts at 0 degrees. Goes from -360 to 360.
- **Tilt view** _(advanced)_: Looks from above (up) or below (down). Starts at 15 degrees. Goes from -89 to 89.

## Wires in

- [3D Model](../wires/model.md) _(needed)_: A real 3D model made of meshes.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [3D Model](../wires/model.md): A real 3D model made of meshes.
- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Subdivision](smooth-3d.md)
- [Noise Deform 3D](lumpy-3d.md)
- [3D Modeler](modeler-3d.md)
- [3D Object](object-3d.md)
