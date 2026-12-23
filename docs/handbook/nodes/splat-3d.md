# Gaussian Splat

_Generate_

Shows a 3D scan (a splat file) as a 3D object: move, turn and resize it like a 3D Object. A camera only affects the objects wired to it.

## How to use

1. Choose your splat file (.ply or .splat) in Splat file. If it is upside down, change Up axis.
2. Drag it in the viewer: Move, Rotate and Scale on the picture work exactly as on a 3D Object. To turn it about another spot (where you stand, a hinge), open Pivot and press Move pivot.
3. Too many long streaks? Render style Clean (the default) tames them; Streaky shows the file exactly.
4. To see it in your room, open its Camera section and press Show in AR, then tap the floor to place it.

## In more detail

Renders a Gaussian splat scan (a .ply from a 3D Gaussian Splatting trainer, or a .splat file) with the same Camera, transform and spin as the other 3D nodes. Soft splats are depth sorted for an exact picture; draft playback uses a cheaper order-independent blend. Color includes view-dependent shine (spherical harmonics degree 1; higher degrees are skipped). Crop away floaters, make the splats sharp or square for a chunky pixel-art look. Perspective and orthographic cameras are exact; fisheye, panoramic and cylindrical cameras are drawn with a perspective lens. Compressed splat files (.compressed.ply, .spz) are not supported.

## Settings

- **Splat file**: A .ply (standard 3D Gaussian Splatting, binary) or .splat file. With several files, each batch item uses its own. Nothing chosen = an empty frame. Your own files: drop them on the node or choose them here.
- **Fit to view** _(advanced)_: Center the scene and scale it (ignoring stray floaters) to fill the same space as the 3D Object shapes. Off = the file’s own units. A switch, on to start with.
- **Up axis**: Which way is up in the file. Many scans are upside down (the trainer’s COLMAP frame has y pointing down). Automatic reads a note in the file if there is one, finds the ground plane of a flat scene, and otherwise assumes y-down. It is a guess: pick a preset if it is wrong. Choices: Automatic; As in the file; Y down; Z up. Starts as Automatic.
- **Move X**: Scene units (the object is about 2 wide). Wire a number here to move it. Starts at 0. Goes from -20 to 20.
- **Move Y**: Up is positive. Starts at 0. Goes from -20 to 20.
- **Move Z**: Away from the camera is positive. Starts at 0. Goes from -20 to 20.
- **Object scale**: Starts at 1. Goes from 0.01 to 20.
- **Frame X** _(advanced)_: Ignored when a Camera is wired in. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame Y** _(advanced)_: Position in the frame (built-in camera only). Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame size** _(advanced)_: Fraction of the frame’s shorter side. Ignored when a Camera is wired in. Starts at 0.6 of the picture size (0 to 1). Goes from 0.02 to 3.
- **Built-in camera** _(advanced)_: Choices: Perspective; Orthographic. Starts as Perspective.
- **Perspective** _(advanced)_: Higher = camera closer, stronger perspective. Starts at 30 degrees. Goes from 5 to 90.
- **Rotate X**: Tilt. Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Y**: Turn. Starts at 0 degrees. Goes from -360 to 360.
- **Rotate Z**: Roll. Starts at 0 degrees. Goes from -360 to 360.
- **Spin X** _(advanced)_: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin Y**: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin Z** _(advanced)_: Turns per loop (whole, so it loops exactly) or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from -16 to 16, whole numbers only.
- **Spin around** _(advanced)_: Own axes: the object spins about itself however it is tilted, like a tilted record turning on its spindle. Scene's axes: it spins about the upright and level directions of the scene, so a tilted object wobbles round. Choices: The object's own axes; The scene's axes. Starts as The object's own axes.
- **Pivot X** _(advanced)_: The point the object turns and resizes around, measured from its middle (before scale). 0, 0, 0 = the middle. Changing it here moves Move X / Y / Z too, so the object stays where it is. Starts at 0. Goes from -20 to 20.
- **Pivot Y** _(advanced)_: Up is positive. A standing object turns on its feet with the pivot at its lowest point. Starts at 0. Goes from -20 to 20.
- **Pivot Z** _(advanced)_: Starts at 0. Goes from -20 to 20.
- **Render style**: Clean tames the long streaks and big smudges trained scans often have, for a more realistic picture. Streaky draws every splat exactly as stored in the file: the raw, painterly look. Choices: Clean; Streaky. Starts as Clean.
- **Streak limit** _(advanced)_: How long a splat may be compared to its width. Lower = rounder and softer, higher = closer to the raw file. Starts at 4. Goes from 1.5 to 20.
- **Splat size**: Multiplies every splat’s size. Below 1 shows the individual points, above 1 fills gaps. Starts at 1. Goes from 0.05 to 4.
- **Opacity** _(advanced)_: Multiplies every splat’s opacity (above 1 makes faint splats more solid). Starts at 1. Goes from 0 to 3.
- **Min opacity** _(advanced)_: Removes splats whose opacity (after the multiplier) is below this. Raising it cleans up haze and floaters. Starts at 0.02. Goes from 0 to 1.
- **Splat shape** _(advanced)_: Soft = the real Gaussian. Sharp = hard-edged ellipses. Square = screen-aligned squares (a chunky, voxel-like look that suits pixel art). Sharp and Square make splats opaque above half opacity. Choices: Soft; Sharp; Square. Starts as Soft.
- **Exposure** _(advanced)_: In stops. Starts at 0. Goes from -4 to 4.
- **Saturation** _(advanced)_: Starts at 1. Goes from 0 to 2.
- **Tint** _(advanced)_: Multiplies every color. A color, starting at #ffffff.
- **View-dependent** _(advanced)_: Spherical harmonics degree 1 from the file, when it has them: colors shift a little with the viewing angle. Turn off for the flat base color. A switch, on to start with.
- **Fade tiny splats** _(advanced)_: Mip-Splatting style: compensates the 0.3 px low-pass filter so splats smaller than a pixel fade out instead of making the distance too bright. Only for files trained that way: standard trainers (Brush, the original 3DGS) are not, and with it on their scenes look washed out and see-through. A switch, off to start with.
- **Crop** _(advanced)_: Cuts away floaters. The crop lives in the fitted scene space (the whole scene is about 2 wide) and turns with the object. Choices: Off; Box; Sphere. Starts as Off.
- **Invert crop** _(advanced)_: Keep the outside instead. A switch, off to start with.
- **Crop center X** _(advanced)_: Starts at 0. Goes from -8 to 8.
- **Crop center Y** _(advanced)_: Starts at 0. Goes from -8 to 8.
- **Crop center Z** _(advanced)_: Starts at 0. Goes from -8 to 8.
- **Box half width** _(advanced)_: Starts at 1. Goes from 0.01 to 8.
- **Box half height** _(advanced)_: Starts at 1. Goes from 0.01 to 8.
- **Box half depth** _(advanced)_: Starts at 1. Goes from 0.01 to 8.
- **Sphere radius** _(advanced)_: Starts at 1. Goes from 0.01 to 8.
- **Max splats** _(advanced)_: A scene with more splats keeps the largest and most opaque ones (the same ones every time). Memory is 100 bytes per splat. Starts at 1000000. At least 1000.
- **Blending** _(advanced)_: Sorted = exact back-to-front order (sorted again only when the camera moves). Draft = cheap order-independent blend, a little different in dense areas. Automatic uses Sorted for export and still preview, Draft while playing at reduced resolution. Choices: Automatic; Sorted; Draft. Starts as Automatic.
- **Background** _(advanced)_: Color behind the splats. Fully transparent by default. A color, starting at #000000.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Depth](../wires/image.md): A picture (one frame of a picture or video).

## Known limitations

Compressed .spz files are not supported.

## Connect next

- [3D Object](object-3d.md)
- [World AR Camera](world-ar.md)
- [3D Camera](camera.md)
- [Physics](physics.md)
