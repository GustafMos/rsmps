# Walk Controls

_Input_

A camera you can walk around with. It moves any 3D object it is wired to (a splat, a scan, a 3D Object) through the scene.

## How to use

1. Press Walk around on your splat (or wire this node's Camera output into any 3D node's Camera input).
2. Press Walking. W A S D move, drag in the picture to look around, Q goes down, E goes up, hold Shift to run. On a phone, use the joystick and drag to look.
3. Press Esc or Walking again to stop. The place you walked to is saved. Press Reset to go back to the start.

## In more detail

Walk or fly through a 3D scene. Wire its Camera output into a Gaussian Splat, Scan 3D or any 3D object, press Walking, then use W A S D and drag to look. The spot you walk to is kept.

## Settings

- **Movement**: Choices: Walk (W moves you forward along the ground, however you look. Q and E change your height); Fly (W moves you the way you are looking, up or down included). Starts as Walk.
- **Speed**: How far you move in one second, in scene units (a fitted splat is about 2 units wide). Shift runs 2.5 times faster. Starts at 0.8. Goes from 0.01 to 100.
- **Look speed**: Degrees you turn for each pixel you drag. Starts at 0.3. Goes from 0.02 to 5.
- **Sideways**: How far you have moved (x, y, z), set by walking. Type a number to jump somewhere. Added to the input camera's position. Starts at 0. At least -100000.
- **Up**: Starts at 0. At least -100000.
- **Forward**: Starts at 0. At least -100000.
- **Turn**: Which way you face, in degrees from the input camera. Positive turns right. Starts at 0 degrees. At least -100000.
- **Look up**: Positive looks up. Held within 89 degrees so the view never flips. Starts at 0 degrees. Goes from -89 to 89.
- **Forward key** _(advanced)_: One key. The arrow keys always work too: up and down move, left and right turn. Text, starting as "w".
- **Back key** _(advanced)_: Text, starting as "s".
- **Left key** _(advanced)_: Text, starting as "a".
- **Right key** _(advanced)_: Text, starting as "d".
- **Up key** _(advanced)_: Text, starting as "e".
- **Down key** _(advanced)_: Text, starting as "q".
- **Run key** _(advanced)_: Hold this to move faster. Type shift, control or a letter. Text, starting as "shift".

## Wires in

- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Camera](../wires/camera.md): A 3D camera: the point of view, field of view and what it carries with it.

## Connect next

- [Gaussian Splat](splat-3d.md)
- [3D Scan](scan-3d.md)
- [3D Camera](camera.md)
