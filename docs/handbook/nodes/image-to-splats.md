# Image to Splats

_Generate_

Turns a picture (and its depth) into a 3D object made of soft splats, so a camera can move around it. It moves, turns and resizes like a 3D Object.

## How to use

1. Wire your picture into Picture. For real relief also wire a depth picture into Depth.
2. Wire a Camera to look around it, or drag it in the viewer: Move, Rotate and Scale work exactly as on a 3D Object. Use Pivot to turn it about another spot.
3. To see it in your room, open its Camera section and press Show in AR.

## Needs to be wired

- **Picture** _(needed)_: Wire the picture to turn into splats.

## In more detail

Turns a picture into soft 3D splats and lets you move a camera around it: quick 2.5D parallax from any photo, video frame or 3D render. Wire a depth picture (Depth from Image, an AI depth map, or the Depth output of 3D Object / SDF 3D / Image to 3D) for real relief; without one the depth is a labeled GUESS (a flat card, brightness, or a center bulge). Splats are generated on the GPU, one per sampled pixel, so video works every frame. Depth jumps stretch splats into ragged smears: Edge break drops or shrinks them.

## Settings

- **Splats across**: Grid samples along the picture’s long side: 640 on a 16:9 picture is about 230,000 splats. More = sharper and slower. Starts at 640. Goes from 16 to 2048, whole numbers only.
- **Splat size**: 1 overlaps neighbors just enough to leave no holes when viewed from the capture camera. Starts at 1. Goes from 0.2 to 3.
- **Thickness**: How thick each splat is along the surface (in cells). 0 = paper thin. Starts at 0.3. Goes from 0 to 3.
- **Splat shape** _(advanced)_: Choices: Soft; Sharp; Square. Starts as Soft.
- **Jitter** _(advanced)_: Shifts every splat randomly inside its cell (the same shift every frame): breaks up the regular grid for a painterly texture. Starts at 0. Goes from 0 to 1.
- **Opacity** _(advanced)_: Starts at 1. Goes from 0 to 1.5.
- **Depth picture is** _(advanced)_: How the wired Depth picture is read. Depth-estimation tools usually make near = white. "From 3D nodes" reads the Depth output of 3D Object / SDF 3D / Image to 3D: distance in scene units in red, alpha 1 where something was hit. Choices: White = near; Black = near; From 3D nodes. Starts as White = near.
- **Near distance** _(advanced)_: Scene units from the capture camera of the nearest depth (brightness encodings only). Starts at 3.5. Goes from 0.05 to 100.
- **Far distance** _(advanced)_: Distance of the farthest depth. The further apart near and far are, the stronger the parallax. Starts at 5.5. Goes from 0.05 to 200.
- **Guess depth** _(advanced)_: Used when no Depth is wired. Only used when no Depth picture is wired. A GUESS, not a measurement (add Depth from Image for a better one): a flat card, brightness (bright = near), a dome bulging at the center, or both. Wire a real depth map for believable results. Choices: Flat card; Brightness; Center bulge; Brightness + bulge. Starts as Center bulge.
- **Edge break** _(advanced)_: Splats stretched across a depth jump (the rubber-sheet look) are dropped or shrunk. 0 = off (ragged smears), 1 = even gentle slopes are cut. Starts at 0.5. Goes from 0 to 1.
- **Stretched splats** _(advanced)_: Choices: Shrink; Drop. Starts as Shrink.
- **Capture FOV** _(advanced)_: The lens the picture was taken with (on the short side). Ignored when a Capture camera is wired. Starts at 40 degrees. Goes from 5 to 120.
- **Capture distance** _(advanced)_: Where the picture sits: the capture camera is this far in front of the center of the scene. Also the default view. Ignored when a Capture camera is wired. Starts at 4.5. Goes from 0.1 to 100.
- **Move X**: Scene units. Moves the whole picture cloud. Wire a number here to move it. Starts at 0. Goes from -20 to 20.
- **Move Y**: Up is positive. Starts at 0. Goes from -20 to 20.
- **Move Z**: Away from the camera is positive. Starts at 0. Goes from -20 to 20.
- **Object scale**: Starts at 1. Goes from 0.01 to 20.
- **Rotate X**: Tilt the whole picture cloud. Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Y**: Turn the whole picture cloud. Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Z**: Roll. Starts at 0 degrees. Goes from -360 to 360.
- **Spin X** _(advanced)_: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin Y**: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin Z** _(advanced)_: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin around** _(advanced)_: Own axes: the object spins about itself however it is tilted, like a tilted record turning on its spindle. Scene's axes: it spins about the upright and level directions of the scene, so a tilted object wobbles round. Choices: The object's own axes; The scene's axes. Starts as The object's own axes.
- **Pivot X** _(advanced)_: The point the object turns and resizes around, measured from its middle (before scale). 0, 0, 0 = the middle. Changing it here moves Move X / Y / Z too, so the object stays where it is. Starts at 0. Goes from -20 to 20.
- **Pivot Y** _(advanced)_: Up is positive. A standing object turns on its feet with the pivot at its lowest point. Starts at 0. Goes from -20 to 20.
- **Pivot Z** _(advanced)_: Starts at 0. Goes from -20 to 20.
- **Background**: Color behind the splats. Fully transparent by default. Wire a picture to paint it pixel by pixel. A color, starting at #000000.

## Wires in

- [Picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Depth](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Camera (view)](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Capture camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Depth](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Gaussian Splat](splat-3d.md)
- [Depth from Image](depth-estimate.md)
- [3D Camera](camera.md)
