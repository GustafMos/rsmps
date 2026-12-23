# Camera Tracker

_Transform_

Follows the camera in your footage, so a 3D object you add stays in place on the floor of the shot.

## How to use

1. Wire your clip in and press Track. It runs on this computer (the COLMAP add-on) and takes a few minutes.
2. Turn on Show track points to see what it locked on to: small dots that should stick to the scene. Then press Put a 3D object in this shot.
3. Do more > Show room as points adds a Draw Points that draws the tracked spots in the room: dots that stay stuck to it (the Room points output).
4. To use the camera in Blender, press Save for Blender and open the .glb file there.

## Needs to be wired

- **Clip** _(needed)_: The clip to follow. The camera has to move through the scene (walking, a slider, a drone); a camera that only turns on a tripod cannot be tracked.

## In more detail

Finds where the camera was in a clip (camera tracking, match moving) so you can add a 3D object that stays put in the shot. Press Track once: it runs on your computer with the COLMAP add-on (desktop app only), solves a camera for every frame and finds the floor. The Camera output moves with the footage: wire it into a 3D Object, or press Put a 3D object in this shot. Save for Blender writes the camera and the tracked points as a .glb file. The camera has to move: a tripod pan cannot be tracked. Until you press Track the clip passes through.

## Settings

- **Show track points**: Draws the points the tracker locked on to as small dots over the footage. They should stay stuck to the scene as the camera moves. If they slide around, the track is not good. A switch, on to start with.
- **Every 2nd frame**: Tracks every other frame and fills in the frames between. Twice as fast: use it for long clips. A switch, off to start with.
- **Floor height**: Raise or lower the floor the 3D objects stand on. If an object floats above the ground in the footage, make this lower; if it sinks into it, make it higher. Starts at 0. Goes from -5 to 5.
- **Turn**: Turns the whole scene round the floor, to change which way is forward for the objects you add. Starts at 0 degrees. Goes from -180 to 180.
- **Scale**: How big the scene is. 1 is the size the tracker guessed: the camera about 1.5 units above the floor. Raise it to make objects look smaller in the shot, lower it to make them look bigger. Starts at 1. Goes from 0.05 to 20.
- **Max side**: Frames are made at most this many pixels on their long side before they are tracked. Smaller is faster; bigger can be more exact. Starts at 1280. Goes from 480 to 2560, whole numbers only.
- **Matching**: How frames are paired. Automatic compares each frame with the ones around it (right for video). Compare every pair is slow and only helps when the camera comes back to places it has been. Choices: Automatic; Neighbouring frames; Compare every pair. Starts as Automatic.
- **Use from**: Start of the part of the clip to track. Starts at 0 seconds. Goes from 0 to 3600.
- **Use until**: End of the part of the clip to track. 0 = to the end. Starts at 0 seconds. Goes from 0 to 3600.
- **Tracked**: Set it in the panel and watch what changes.

## Wires in

- [Clip](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Picture](../wires/image.md): A picture (one frame of a picture or video).
- [Camera](../wires/camera.md): A 3D camera: the point of view, field of view and what it carries with it.
- [Room points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Known limitations

Works only in the desktop app.

Needs the COLMAP add-on, which you install in Plugins.

## Connect next

- [Splat from Video](splat-train.md)
- [3D Object](object-3d.md)

## See it working

These templates use it. Open one and press play.

- **Explosion in your footage** (template): Drop in a clip you filmed while moving, press Track on Camera Tracker, and an explosion goes off on the floor of your shot, lighting it and throwing shadows.
