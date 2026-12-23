# 3D Camera

_Generate_

A virtual camera for 3D Objects. Pick a lens and a viewpoint, wire its Camera output into a 3D Object, and that object is seen through it.

## How to use

1. Wire the Camera output into the Camera socket of each 3D Object you want to see through it.
2. Pick a Lens and a Viewpoint (Orbit lets you set the angle and distance).
3. To keep the camera on a moving object, wire the same Motion that moves it into Look at, or press "Point the camera at this" on the object. For depth of field that follows it, wire a Motion into Focus on (Advanced) and Focus distance into the blur's Focal distance through a Remap.

## In more detail

A virtual 3D camera for 3D Object nodes (not the live webcam; see Webcam). Pick a lens (flat, perspective, fisheye, 360° panorama, cylinder), a viewpoint and optional looping camera motion. Wire it into any number of 3D objects, or give each object its own: a camera only affects the objects wired to it, so you can use as many cameras as you like. It can also set the light of its objects.

## Settings

- **Lens**: Choices: Perspective; Orthographic; Isometric; Dimetric; Fisheye; Panorama 360°; Cylindrical 360°. Starts as Perspective.
- **Viewpoint**: Choices: Orbit; Three-quarter; Front; Side; Top; Free. Starts as Orbit.
- **Motion**: Choices: None; Orbit around; Dolly in and out; Sway side to side; Roll. Starts as None.
- **Motion cycles**: Whole repeats per loop so the motion loops exactly. Starts at 1 cycles per loop, or per second (the unit button). Goes from 1 to 16, whole numbers only.
- **Motion amount**: Dolly: fraction of the distance. Sway: fraction of 60°. Orbit and roll always do whole turns. Starts at 0.35. Goes from 0 to 1.
- **Field of view**: Across the frame’s shorter side. Fisheye accepts up to 360°; for cylindrical it is the vertical view. Starts at 40 degrees. Goes from 5 to 360.
- **View size** _(advanced)_: How many scene units fit across the shorter side. Smaller = zoomed in. Starts at 2.8. Goes from 0.1 to 40.
- **Distance**: 0 = automatic: far enough for a normal lens, close for fisheye / panorama / cylinder where the object needs to fill more of the view. Starts at 0. Goes from 0 to 60.
- **Angle around**: Starts at 0 degrees. Goes from -360 to 360.
- **Height angle**: Starts at 15 degrees. Goes from -89 to 89.
- **Position X**: Starts at 0. Goes from -60 to 60.
- **Position Y**: Starts at 1. Goes from -60 to 60.
- **Position Z**: Starts at -4.5. Goes from -60 to 60.
- **Look-at X** _(advanced)_: Starts at 0. Goes from -60 to 60.
- **Look-at Y** _(advanced)_: Starts at 0. Goes from -60 to 60.
- **Look-at Z** _(advanced)_: Starts at 0. Goes from -60 to 60.
- **Move with it** _(advanced)_: Only with a Motion wired into Look at, on the Free viewpoint: the camera keeps its Position as an offset from the object and travels with it. Off = the camera stays put and only turns to look. A switch, off to start with.
- **Roll** _(advanced)_: Tilt the horizon. Starts at 0 degrees. Goes from -360 to 360.
- **Lens shift X** _(advanced)_: Slides the picture sideways without changing perspective (fraction of the shorter side). Starts at 0. Goes from -2 to 2.
- **Light for objects** _(advanced)_: Sets the light of every 3D object wired to this camera (an object can opt out with its "Light from camera"). Several cameras can each light their own objects. A switch, off to start with.
- **Light azimuth** _(advanced)_: Where the light comes from, left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Ambient light** _(advanced)_: How much of the light comes from everywhere. Starts at 0.35. Goes from 0 to 1.
- **Lens shift Y** _(advanced)_: Slides the picture up or down without changing perspective. Starts at 0. Goes from -2 to 2.

## Wires in

- [Look at](../wires/motion.md) _(optional)_: Where a 3D object is and how it is turned (position, rotation, size).
- [Focus on](../wires/motion.md) _(optional)_: Where a 3D object is and how it is turned (position, rotation, size).

## Wires out

- [Camera](../wires/camera.md): A 3D camera: the point of view, field of view and what it carries with it.
- [Focus distance](../wires/number.md): A single number.

## Connect next

- [3D Object](object-3d.md)
- [Physics](physics.md)
- [Path Camera](path-camera.md)

## See it working

These templates use it. Open one and press play.

- **Crumbling Statue** (template): A stone figure made of points stands for a second, then crumbles into a pile of sand. Swap the figure for any 3D object.
- **Bead Ball** (template): A ball of shiny beads drops, bounces and wobbles like jelly. Change Stiffness on Bouncy jelly.
- **Worn and mossy** (template): A stone block with moss and small leaves on top and dirt in its corners, placed by its shape. Change the shape on the 3D Modeler and the moss follows.
