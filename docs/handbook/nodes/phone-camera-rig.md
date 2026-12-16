# Phone 3D Camera Rig

_Input_

Replaced by Phone Link, whose Camera output already follows the phone. This old node still works in saved projects: wire Phone Motion's yaw, pitch and roll (and position) in.

## How to use

1. It already works on its own. To feed it, wire a camera into Camera.
2. Change Yaw, Pitch and Roll in the panel until it does what you want. Yaw: Wire Phone Motion → Yaw.
3. Use the Camera output: wire it into a node that takes a camera.

## Settings

- **Yaw**: Wire Phone Motion → Yaw. Starts at 0 degrees. At least -1000000.
- **Pitch**: Wire Phone Motion → Pitch. Held within ±89.5° so the horizon never flips. Starts at 0 degrees. At least -1000000.
- **Roll**: Wire Phone Motion → Roll. Starts at 0 degrees. At least -1000000.
- **Move X**: Wire Phone Motion → Position X (meters). Scaled by "Scene units per meter". Starts at 0. At least -1000000.
- **Move Y**: Starts at 0. At least -1000000.
- **Move Z**: Starts at 0. At least -1000000.
- **Units per meter**: Starts at 1. Goes from -1000 to 1000.
- **Height offset**: Raises or lowers the camera. Starts at 0. Goes from -1000 to 1000.
- **Orbit mode**: Off: the camera turns its head where it stands. On: the phone swings the camera round the target, always looking at it. A switch, off to start with.
- **Lock roll**: Ignore the phone's roll: the horizon stays level. A switch, off to start with.

## Wires in

- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Camera](../wires/camera.md): A 3D camera: the point of view, field of view and what it carries with it.

## Connect next

- [AR Camera](ar-camera.md)
- [Camera In](camera-in.md)
- [Phone Camera](phone-camera.md)
