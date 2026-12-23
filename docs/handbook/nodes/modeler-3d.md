# 3D Modeler

_Generate_

Build your own 3D shape: start from a cube, pick faces or edges on the picture and pull them out, bevel them or cut them up. Smooth rounds it off.

## How to use

1. Select the node. The picture shows its edges and points. Tap a face to pick it (tap again to unpick; tap an empty spot to pick nothing). Points, Edges and Faces at the top change what a tap picks.
2. With faces picked, drag the yellow arrow to pull them out, or press Extrude, Inset (a smaller face inside), Bevel (soften edges) or Loop Cut; More tools has Mirror, Spin, Solidify, Bridge and others. Set the numbers, then Done. Move drags what you picked (X, Y, Z lock the direction); Delete removes it.
3. On a computer, hover the picture and use G (move), R (turn), S (size), E (extrude), I (inset), Ctrl+B (bevel), Ctrl+R (loop cut), Alt+click an edge (its whole loop), A (all), O (Proportional: nearby points follow), 1 2 3 (points, edges, faces), Delete and Tab. Type a number, Enter keeps it, Esc cancels. Move whole object (or Tab) shows the handles for the whole shape.
4. Turn Smooth up to round the shape off; Save as .glb or .obj in the inspector; 3D Model (or Put in a 3D Scene) shares a picture with other models. Or choose Start from: Recipe and write the shape in a few lines (tick Advanced settings).

## In more detail

Build your own 3D shape: start from a cube, pick faces or edges on the picture and pull them out, bevel them or cut them up. Smooth rounds it off. Save it as a .glb or .obj file to use elsewhere. Transparent background.

## Settings

- **Shape**: Set it in the panel and watch what changes.
- **Start from**: Choices: Cube; Plane; Cylinder; Sphere; Recipe. Starts as Cube.
- **Recipe** _(advanced)_: The shape written as text, for example box 1 1 1 | cut (cyl 0.3 2). Used when Start from is Recipe, until you edit the shape by hand. Start over goes back to it. Text, starting as "box 1 1 1 | bevel sharp 0.08 2".
- **Smooth**: Rounds the shape off. Your edits are kept; set it back to 0 to see the blocky shape. Starts at 0. Goes from 0 to 3, whole numbers only.
- **Smooth crease**: With Smooth up: edges sharper than this stay crisp. 180 rounds everything. Starts at 180 degrees. Goes from 0 to 180.
- **Crease sharpness**: How many Smooth steps those edges stay sharp for. Lower gives a softer, rounder rim. Starts at 5. Goes from 0 to 5.
- **Shading**: Auto is flat (crisp facets) while Smooth is 0 and soft once Smooth is turned up. Auto smooth rounds curved sides and keeps real edges crisp. Choices: Auto; Flat; Smooth; Auto smooth. Starts as Auto.
- **Crease angle**: Faces that meet at more than this keep a crisp edge. Starts at 35 degrees. Goes from 0 to 180.
- **Color**: Wire a picture here to wrap it around the shape, like a Material color map. Not used while a Material is wired in. A color, starting at #5999f2.
- **Show edges**: Draws the edges of every face on top of the shape. A switch, off to start with.
- **Edge color**: A color, starting at #000000.
- **Move X**: Scene units. Wire a number here to move it. Starts at 0. Goes from -20 to 20.
- **Move Y**: Up is positive. Starts at 0. Goes from -20 to 20.
- **Move Z**: Away from the camera is positive. Starts at 0. Goes from -20 to 20.
- **Object scale**: The starting cube is 1 wide; 1.1 makes it the same size as the 3D Object cube. Starts at 1.1. Goes from 0.01 to 20.
- **Scale X** _(advanced)_: Makes the object longer or shorter along its own X axis (width). Size still scales all of it. Starts at 1. Goes from 0.01 to 100.
- **Scale Y** _(advanced)_: Makes the object taller or flatter along its own Y axis (height). Starts at 1. Goes from 0.01 to 100.
- **Scale Z** _(advanced)_: Makes the object deeper or thinner along its own Z axis (depth). Starts at 1. Goes from 0.01 to 100.
- **Frame X**: Ignored when a Camera is wired in. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame Y**: Position in the frame (built-in camera only). Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame size**: Fraction of the frame’s shorter side. Ignored when a Camera is wired in. Starts at 0.6 of the picture size (0 to 1). Goes from 0.02 to 3.
- **Built-in camera**: Choices: Perspective; Orthographic. Starts as Perspective.
- **Perspective**: Higher = camera closer, stronger perspective. Starts at 30 degrees. Goes from 5 to 90.
- **Rotate X**: Tilt. Starts at 25 degrees. Goes from -360 to 360.
- **Rotate Y**: Turn. Starts at 35 degrees. Goes from -360 to 360.
- **Rotate Z**: Roll. Starts at 0 degrees. Goes from -360 to 360.
- **Spin X**: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin Y**: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin Z**: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin around** _(advanced)_: Own axes: the object spins about itself however it is tilted, like a tilted record turning on its spindle. Scene's axes: it spins about the upright and level directions of the scene, so a tilted object wobbles round. Choices: The object's own axes; The scene's axes. Starts as The object's own axes.
- **Pivot X** _(advanced)_: The point the object turns and resizes around, measured from its middle (before scale). 0, 0, 0 = the middle. Changing it here moves Move X / Y / Z too, so the object stays where it is. Starts at 0. Goes from -20 to 20.
- **Pivot Y** _(advanced)_: Up is positive. A standing object turns on its feet with the pivot at its lowest point. Starts at 0. Goes from -20 to 20.
- **Pivot Z** _(advanced)_: Starts at 0. Goes from -20 to 20.
- **Light azimuth**: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height**: Starts at 40 degrees. Goes from -90 to 90.
- **Ambient light**: Starts at 0.35. Goes from 0 to 1.
- **Shininess**: Starts at 0.35. Goes from 0 to 1.
- **Highlight focus**: Starts at 32. Goes from 2 to 256.
- **Cel shading**: Posterises the light into a few flat bands. Great for pixel art. A switch, off to start with.
- **Shading bands**: Starts at 3. Goes from 2 to 8, whole numbers only.
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera with "Match the room's light"), use it instead of the light below. No effect with other cameras. A switch, on to start with.
- **Ground shadow** _(advanced)_: The object casts a shadow on an invisible floor under it. Over a photo or the AR camera it darkens the real floor. A switch, off to start with.
- **Shadow strength** _(advanced)_: 0 = no shadow, 1 = fully black. Starts at 0.6. Goes from 0 to 1.
- **Shadow softness** _(advanced)_: Sharp to very soft edge. Starts at 0.35. Goes from 0 to 1.
- **Ground height** _(advanced)_: 0 puts the floor at the lowest point of the object (in AR: on the surface you placed it on). Positive raises it, negative lowers it. Starts at 0. Goes from -10 to 10.
- **Part name** _(advanced)_: Names this shape on the 3D Model wire, so that Color choices in Model Array can pick it, for example walls. Text.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Material](../wires/material.md) _(optional)_: What the surface of a 3D object looks like (color, shine, texture).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.

## Connect next

- [3D Object](object-3d.md)
- [3D Camera](camera.md)

## See it working

These templates use it. Open one and press play.

- **Worn and mossy** (template): A stone block with moss and small leaves on top and dirt in its corners, placed by its shape. Change the shape on the 3D Modeler and the moss follows.
- **Ivy on a wall** (template): Ivy creeping over a stone wall with a window. Animate Growth to watch it spread, or change the wall: the ivy finds its way over the new shape.
- **Goggles in the rain** (template): Round goggles with frosted glass, a black frame and metal arms, with rain falling on them. Press play. Change the Materials, or the recipe on any 3D Modeler.
