# 3D Scan

_Input_

Holds the photos of a 3D scan taken with your phone and says how well they cover the object or room. Press Make 3D on a computer and the node shows the 3D scene you can fly through.

## How to use

1. Select this node, open its inspector on the Android phone (Chrome) and press Scan an object, or Scan a room. Or press Load scan file to open a scan saved from a phone.
2. Object: tap the floor next to it, fit the ring round it, press Start and walk slowly round. Room: stand near the middle, press Start, turn slowly all the way round, look up at the ceiling and down at the floor, then step sideways about a metre and turn all the way round again, three times. Photos are taken by themselves; the red patches and the percentage show what is still missing. When it says Good, press Done.
3. On a computer with the RSMPS desktop app, press Make 3D in the inspector. It takes minutes. Afterwards the node shows the 3D scene: drag it in the viewer, and wire a Camera into this node to look through your own camera. Too many long streaks? Render style Clean (the default) tames them; Streaky shows it exactly.
4. On a phone, send the scan to the computer first: Scan with a linked phone, or Save scan for a computer and then Load scan file there.

## In more detail

Experimental. Holds a 3D scan taken with the phone's AR view (Android Chrome): either an object (you walk round it) or a whole room (you stand inside, turn round, look up and down, and move a few steps), with where the phone was for each photo and how much is covered. Press Make 3D (desktop app) to turn the scan into a 3D Gaussian splat model you can fly through; until then the picture is a slideshow of the photos. Open the inspector and press Scan an object or Scan a room.

## Settings

- **Scan**: Set it in the panel and watch what changes.
- **Show**: Before Make 3D has run: the slideshow plays every photo once per loop of the project. One photo holds the chosen photo still. Choices: Slideshow of the photos; One photo. Starts as Slideshow of the photos.
- **Photo number**: Which photo to show (1 is the first taken). Starts at 1. Goes from 1 to 9999, whole numbers only.
- **Quality**: Training length and resolution. Draft: 3,000 steps (a minute or two on a recent graphics card). Normal: 10,000 steps. High: 30,000 steps (several times longer). Choices: Draft; Normal; High. Starts as Normal.
- **Refine cameras** _(advanced)_: Also correct small errors in the phone's saved camera positions before training (slower). Automatic: on for a room scan, because phone tracking drifts across a room; off for an object. Try On when an object looks doubled or soft. Choices: Automatic; On; Off. Starts as Automatic.
- **Fit to view** _(advanced)_: Center the 3D scene and scale it (ignoring stray floaters) to fill the same space as the 3D Object shapes. Off = the units COLMAP chose. A switch, on to start with.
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
- **Splat size** _(advanced)_: Multiplies every splat’s size. Below 1 shows the individual points, above 1 fills gaps. Starts at 1. Goes from 0.05 to 4.
- **Opacity** _(advanced)_: Multiplies every splat’s opacity (above 1 makes faint splats more solid). Starts at 1. Goes from 0 to 3.
- **Min opacity** _(advanced)_: Removes splats whose opacity (after the multiplier) is below this. Raising it cleans up haze and floaters. Starts at 0. Goes from 0 to 1.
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

- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Picture](../wires/image.md): A picture (one frame of a picture or video).
- [Shots](../wires/number.md): A single number.
- [Depth](../wires/image.md): A picture (one frame of a picture or video).
- [Solved camera](../wires/camera.md): A 3D camera: the point of view, field of view and what it carries with it.

## Connect next

- [Phone Link](phone-link.md)
- [World AR Camera](world-ar.md)
- [Gaussian Splat](splat-3d.md)
