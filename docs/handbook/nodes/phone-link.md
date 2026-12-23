# Phone Link

_Input_

Links your phone to this computer with one QR code and brings in what the phone sees (Image) and how you move it (Camera).

## How to use

1. Select this node and scan the QR code in the inspector with your phone. Allow the page to open (it warns that the connection is not private: it is your own computer).
2. On the phone press Start and allow the camera and motion. The line on the node says "Picture + movement" when both arrive.
3. Wire Image into any effect, or Camera into the Camera socket of a 3D node: moving the phone now moves the view. Press Recenter in the inspector to set straight ahead.

## In more detail

Use your phone as a camera and a controller at once. One QR code links it: its camera picture comes out of Image, and a ready 3D camera that follows how you move the phone comes out of Camera. Needs the app started with "npm run dev:lan" (or the desktop app) and both devices on the same Wi-Fi.

## Settings

- **Session**: Text.
- **Live tick**: Text.
- **Recorded take**: Set it in the panel and watch what changes.
- **Camera style**: Look around in place: the camera turns its head where it stands, like a window you look through. Swing round the object: the phone moves the camera round the thing it looks at. Choices: Look around; Swing round. Starts as Look around.
- **Keep horizon level**: Ignore the phone's sideways tilt: the horizon stays level. A switch, off to start with.
- **Units per meter**: How far the camera moves in the scene when the phone moves one meter (needs a phone that tracks position, or two fingers on the phone's touch pad). 0 keeps the camera in place. Starts at 1. Goes from -1000 to 1000.
- **Height offset**: Raises or lowers the camera. Starts at 0. Goes from -1000 to 1000.
- **Angles**: Relative: the pose you recentered at is 0. Absolute: referenced to north by the compass (needs Android Chrome, or iPhone with the compass); falls back to relative when the phone has none. Choices: Relative to Recenter; Absolute. Starts as Relative to Recenter.
- **Smoothing**: Live only. 0 = raw sensor; higher removes shake with a little lag. Starts at 0.25. Goes from 0 to 1.
- **Mirror**: Flip the picture horizontally. A switch, off to start with.
- **Rotate**: Auto uses the picture as the phone sends it (phones usually report their orientation). Choices: Auto; 0°; 90° clockwise; 180°; 270° clockwise. Starts as Auto.
- **Advanced outputs**: Shows every movement value (yaw, pitch, roll, position, shake, touch pad...) and the sound as sockets on the node. You never need them for Image and Camera. A switch, off to start with.
- **Sensors from**: Linked phone: the phone you link with the QR code. This device: the motion sensors of the phone or tablet this app is running on (no QR code, no picture). Choices: Linked phone; This device. Starts as Linked phone.
- **Input gain** _(advanced)_: Starts at 0 dB. Goes from -40 to 40.
- **Hear the phone** _(advanced)_: Play the phone's sound on your speakers too. Off: it still goes to the Audio Output, the stream and recordings, you just don't hear it (a phone near the speakers feeds back). A switch, off to start with.
- **Noise gate** _(advanced)_: A switch, off to start with.
- **Gate level** _(advanced)_: Starts at -50 dB. Goes from -90 to -10.
- **Link delay ms** _(advanced)_: How late the phone sound arrives (Wi-Fi + WebRTC, typically 100-300 ms). A Timeline recording this sound moves the take earlier by this much so it lines up. Starts at 150. Goes from 0 to 1000.
- **Movement source** _(advanced)_: Live reads the phone. Recorded plays the movement take you recorded: no phone needed, and exports reproduce it exactly. Choices: Live; Recorded take. Starts as Live.
- **Loop take** _(advanced)_: The take repeats; smoothing wraps around the seam. A switch, off to start with.
- **Loop blend** _(advanced)_: Fades the last frames into the first so the loop has no jump. Shortens the take by this much. Starts at 12. Goes from 0 to 120, whole numbers only.
- **Take smoothing** _(advanced)_: Smooths the recorded take (zero lag). 0 = as recorded. Starts at 0. Goes from 0 to 1.
- **Keep fast moves** _(advanced)_: Smooth small jitter more than large deliberate motion. Starts at 0. Goes from 0 to 1.
- **Repeat the take** _(advanced)_: Play the take again from the start when it ends (otherwise it holds its last pose). A switch, off to start with.

## Wires in

- [Base camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Camera](../wires/camera.md): A 3D camera: the point of view, field of view and what it carries with it.
- [Yaw](../wires/number.md): A single number.
- [Pitch](../wires/number.md): A single number.
- [Roll](../wires/number.md): A single number.
- [Object rotate X](../wires/number.md): A single number.
- [Object rotate Y](../wires/number.md): A single number.
- [Object rotate Z](../wires/number.md): A single number.
- [Rotation rate X (deg/s)](../wires/number.md): A single number.
- [Rotation rate Y (deg/s)](../wires/number.md): A single number.
- [Rotation rate Z (deg/s)](../wires/number.md): A single number.
- [Acceleration X (m/s²)](../wires/number.md): A single number.
- [Acceleration Y (m/s²)](../wires/number.md): A single number.
- [Acceleration Z (m/s²)](../wires/number.md): A single number.
- [Shake (0..1)](../wires/number.md): A single number.
- [Jolt (1 for a moment)](../wires/number.md): A single number.
- [Gravity X (-1..1)](../wires/number.md): A single number.
- [Gravity Y (-1..1)](../wires/number.md): A single number.
- [Tilt X (-1..1)](../wires/number.md): A single number.
- [Tilt Y (-1..1)](../wires/number.md): A single number.
- [Touch X (-1..1)](../wires/number.md): A single number.
- [Touch Y (-1..1)](../wires/number.md): A single number.
- [Touch count](../wires/number.md): A single number.
- [Pinch (1 = none)](../wires/number.md): A single number.
- [Twist (deg)](../wires/number.md): A single number.
- [Pan X](../wires/number.md): A single number.
- [Pan Y](../wires/number.md): A single number.
- [Compass heading (deg)](../wires/number.md): A single number.
- [Position X (m)](../wires/number.md): A single number.
- [Position Y (m)](../wires/number.md): A single number.
- [Position Z (m)](../wires/number.md): A single number.
- [Pad tap (1 for a moment)](../wires/number.md): A single number.
- [Object rotate XYZ](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Rotation rate XYZ](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Acceleration XYZ](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Position XYZ (m)](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Sound](../wires/audio.md): Sound.
- [Silent tap (always live)](../wires/audio.md): Sound.

## Known limitations

Needs the desktop app or a local copy of RSMPS run with its local server (npm run dev:lan); the hosted web version cannot run it.

## Connect next

- [3D Object](object-3d.md)
- [World AR Camera](world-ar.md)
- [3D Camera](camera.md)
