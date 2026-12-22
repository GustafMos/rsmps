# Marker Camera

_Detect & Track_

Finds a printed square marker in the camera picture and gives you a 3D camera that stays fixed to the room.

## How to use

1. Print the marker from its settings and lay it flat.
2. Wire the live camera picture into Picture in.
3. Wire Camera into the camera socket of your 3D scene so 3D objects stand on the marker.

## Needs to be wired

- **Picture in** _(needed)_: The live camera picture that can see the marker.

## In more detail

Anchors 3D objects in the room with a printed square marker. Print the marker (button below), lay it flat, and point the camera at it: this node finds it in the picture and outputs a 3D camera that stands exactly where your phone is, so a 3D Object wired to it stands on the marker and stays there while you walk round it. Wire a Camera In (back camera) or a filmed clip into Picture in; wire Camera into the 3D Object; merge the object over this node's Picture output.

## Settings

- **Marker**: Which marker to follow when several are in view. Any = the largest one. Choices: Any marker; Marker 1; Marker 2; Marker 3; Marker 4; Marker 5; Marker 6. Starts as Any marker.
- **Field of view**: Of the real camera, across the picture's shorter side. A phone's main back camera is about 40 for wide (16:9) video and about 52 for 4:3. If it is wrong the object leans or slides when you move round the marker: adjust until a tall object stands straight from every side. Browsers do not report this number, so it has to be set by eye. Starts at 45 degrees. Goes from 5 to 150.
- **Object size**: How large the 3D scene is against the marker. At 1 the black square is 2 scene units wide: the standard cube (1.1 wide) covers a little over half of it, the standard ball nearly all. 2 = everything twice as large. Starts at 1. Goes from 0.05 to 20.
- **Floor height**: The height of the paper in the scene. -0.55 is the underside of the standard cube, so it stands on the marker; the standard ball needs -0.95. 0 puts the paper through the middle of the scene (then lift objects with their own Move Y). Starts at -0.55. Goes from -20 to 20.
- **Smoothing**: Calms the small trembling of the object. It smooths a lot while the camera is nearly still and little while it moves, so the object does not trail. 0 = off. After Analyze clip it smooths with no trailing at all. Starts at 0.5. Goes from 0 to 1.
- **When lost**: What happens when the marker is covered, out of view or too blurred. The object first stays where it was for the hold time. Fade out needs Found wired into the opacity of the merge; without that wire it disappears at the end of the fade. Before the marker was ever seen, nothing is shown. Choices: Keep it there; Fade out; Hide. Starts as Fade out.
- **Hold time**: How long the object stays in place after the marker is lost, before it fades or hides. Bridges short blinks (a hand passing, a blurred frame). Starts at 0.4 seconds. Goes from 0 to 10.
- **Search size**: The picture is searched in a small copy. Larger finds a marker further away and steadies the pose, but costs time on every frame. The marker should be at least a tenth of the picture wide. Choices: Small, fastest; Medium; Large; Very large, slow. Starts as Medium.
- **Show what is found**: Draws on the Picture output: a green outline on the marker (yellow dot = its top-left corner), the three axes of the scene (red x, green up, blue away), and a red rim while the marker is not in the frame. A switch, off to start with.
- **Cover the marker**: Paints the black square over with the paper around it on the Picture output, so it does not show under the object. Needs the white margin around the marker to be in view. A switch, off to start with.
- **Flat picture size**: Width of the Flat picture lying on the marker, in marker widths. 1 = exactly over the black square; 1.4 also covers the white margin. Starts at 1. Goes from 0.1 to 20.
- **Marker width cm**: The real width of the black square. Only used for the Distance output (centimetres from the camera to the marker). Starts at 10. Goes from 1 to 200.
- **Hold picture** _(advanced)_: On a live source the picture waits a few frames for this tracker, so its result fits the movement. Off: the picture is never late and the result trails a little. A switch, on to start with.

## Wires in

- [Picture in](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Flat picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Camera](../wires/camera.md): A 3D camera: the point of view, field of view and what it carries with it.
- [Picture](../wires/image.md): A picture (one frame of a picture or video).
- [Found](../wires/number.md): A single number.
- [Marker region](../wires/regions.md): Areas found in the picture (such as faces or objects), each with a box.
- [Distance](../wires/number.md): A single number.
- [Camera position XYZ](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Camera turn XYZ](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Flat picture on marker](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [World AR Camera](world-ar.md)
- [Region Overlay](region-overlay.md)

## See it working

These templates use it. Open one and press play.

- **An object standing on a marker** (template): Augmented reality with a printed marker. Put a Camera In (back camera) in place of the marker picture, print the marker from Marker Camera, and walk round it.
