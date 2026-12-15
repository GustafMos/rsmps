# AR Camera

_Input_

A 3D camera that follows the way the phone is pointing, so a 3D object stays put in the room while you look around (turning only, not walking).

## How to use

1. Add it. It needs no wires: it makes a camera by itself.
2. Change Session, Live tick and Sensors from in the panel until it does what you want.
3. Use the Camera output: wire it into a node that takes a camera.

## In more detail

A 3D camera that follows the way the phone is pointing, so a 3D object stays put in the room while you look around (turning only, not walking). Wire it into a 3D Object's Camera input and merge the object over the Camera In picture of the back camera. Record a move to export it. For an object that also stays put while you walk, use Marker Camera.

## Settings

- **Session**: Text.
- **Live tick**: Text.
- **Recorded take**: Set it in the panel and watch what changes.
- **Sensors from**: This device: the phone or tablet this app is running on. Linked phone: a second phone linked by QR code (needs the desktop app or LAN mode). Choices: Linked phone; This device. Starts as Linked phone.
- **Source**: Live follows the phone. Recorded plays the take you recorded: no sensors needed, and exports reproduce it exactly. Choices: Live; Recorded take. Starts as Live.
- **Field of view**: Across the picture's shorter side, like 3D Camera. It must match the real camera: a phone's main back camera is about 40 for wide (16:9) video and about 52 for 4:3. Turn the phone slowly and adjust until the object stops sliding against the camera picture. Starts at 45 degrees. Goes from 5 to 150.
- **Distance**: How far in front of you the middle of the 3D scene is after Recenter. Starts at 4.5. Goes from 0 to 100.
- **Eye height**: Raises the camera: above 0 the scene sits lower, as if it stood on the floor. Starts at 0. Goes from -100 to 100.
- **Smoothing**: Live only. 0 = raw sensor. Higher is calmer but the object trails behind the camera picture when you turn fast. Starts at 0.15. Goes from 0 to 1.
- **Loop take**: The take repeats; smoothing wraps around the seam. A switch, off to start with.
- **Loop blend**: Fades the last frames into the first so the loop has no jump. Shortens the take by this much. Starts at 12. Goes from 0 to 120, whole numbers only.
- **Take smoothing**: Smooths the recorded take (zero lag: the move is not delayed). 0 = as recorded. Starts at 0. Goes from 0 to 1.
- **Keep fast moves**: Smooth small jitter more than large deliberate motion. Starts at 0. Goes from 0 to 1.
- **Repeat the take**: Play the take again from the start when it ends (otherwise it holds its last pose). A switch, off to start with.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Camera](../wires/camera.md): A 3D camera: the point of view, field of view and what it carries with it.

## Connect next

- [Phone Motion](phone-motion.md)
- [Phone 3D Camera Rig](phone-camera-rig.md)
- [Camera In](camera-in.md)
