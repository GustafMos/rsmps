# World AR Camera

_Input_

A camera that follows your phone through the room, so a 3D object stands on the real floor and is lit and shadowed like the room. It only affects the 3D objects wired to it.

## How to use

1. Select a 3D object and press Show in AR in its Camera section: this adds the camera and wires the object to it. You can also tick objects in the list "Objects in AR" below.
2. View the object (the eye on its node), then press Start AR (Android Chrome), move the phone until a ring shows on the floor and tap to place.
3. The room light and the real floor reach every wired object by themselves: there is nothing else to wire. You can use several cameras, each with its own objects.

## In more detail

Experimental. A 3D camera that follows the phone through the room (walking included) using the browser's built-in AR, so a 3D object stands on a real floor or table. Wire it into a 3D Object's Camera input, view the object and press "Start AR" in the inspector (Android Chrome). A recorded take plays back in the normal viewer, in step with the camera clip recorded with it. The Picture output is what the camera sees right now (in AR, the AR camera picture; outside AR, the back camera), so you can use the room as a texture.

## Settings

- **Live pose**: Set it in the panel and watch what changes.
- **Live tick**: Text.
- **Recorded take**: Set it in the panel and watch what changes.
- **Object size**: How wide a default 3D Object is in the room, in meters. Pinching in the AR view scales on top of this. Starts at 0.5. Goes from 0.01 to 50.
- **Lift**: 1 stands a default 3D Object on the surface. 0 puts its middle on the surface (half of it is below). Starts at 1. Goes from -10 to 10.
- **Advanced outputs**: Shows the Zoom and the five Light sockets on the node. You never need them for the room light: it reaches the 3D objects through the camera. A switch, off to start with.
- **Match room light**: While the AR view is open (and in a take recorded with it), the 3D nodes that take this camera light their object like the room: the light's direction and how much is ambient. Needs a phone that estimates light; the AR view says "light: yes" or "light: no". Switched off, the phone is not asked to estimate light at all, which saves it some work. A 3D node can opt out with its "Light from camera". A switch, on to start with.
- **Flat pictures**: How a picture that does not look through this camera (any ordinary node) stands in the room when you open the AR view on it. Choices: Standing; Lying on the surface; Always facing you. Starts as Standing.
- **Picture width**: Width of a flat picture in the room, in meters. Starts at 0.5. Goes from 0.02 to 20.
- **Recording rate**: How many times a second the AR view notes the phone and takes a camera picture while recording, and the frame rate of the saved video. The phone's AR camera often runs at 30: asking for more records at what it gives, and the AR view says so. Choices: Match project; 24 per second; 25 per second; 30 per second; 60 per second. Starts as Match project.
- **Steadying**: How steady the object stays when the phone moves. Automatic: the object is drawn a little ahead only while you clearly walk or swing the phone, and not at all while you hold still. Off: always for where the phone is now. Predict movement: always ahead, which helps on fast moves when the picture is late and can add wobble when holding still. Choices: Automatic; Off, as before; Predict movement. Starts as Automatic.
- **Save video**: After you close the AR view, make a video file of the recording: the camera picture with the object over it. It is added to Media and downloaded. A switch, on to start with.
- **Take starts at**: When the take begins on the timeline. Keep it the same as the start of its camera clip. Starts at 0 seconds. Goes from -3600 to 3600.
- **Repeat the take**: Play the take again from the start when it ends (otherwise it holds its last pose). A switch, off to start with.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Camera](../wires/camera.md): A 3D camera: the point of view, field of view and what it carries with it.
- [Picture](../wires/image.md): A picture (one frame of a picture or video).
- [Light azimuth](../wires/number.md): A single number.
- [Light height](../wires/number.md): A single number.
- [Light strength](../wires/number.md): A single number.
- [Ambient](../wires/number.md): A single number.
- [Ambient colour](../wires/color.md): One color.
- [Depth](../wires/image.md): A picture (one frame of a picture or video).
- [Zoom](../wires/number.md): A single number.

## Connect next

- [3D Object](object-3d.md)
- [Physics](physics.md)
- [3D Camera](camera.md)
