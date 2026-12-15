# Phone Motion

_Input_

Replaced by Phone Link for a phone linked by QR code (one code for picture and movement).

## How to use

1. Add it. It needs no wires: it makes a number by itself.
2. Change Session, Live tick and Sensors from in the panel until it does what you want.
3. Its outputs are Yaw, Pitch, Roll, Object rotate X, Object rotate Y, Object rotate Z, Rotation rate X (deg/s), Rotation rate Y (deg/s), Rotation rate Z (deg/s), Acceleration X (m/s²), Acceleration Y (m/s²), Acceleration Z (m/s²), Shake (0..1), Jolt (1 for a moment), Gravity X (-1..1), Gravity Y (-1..1), Tilt X (-1..1), Tilt Y (-1..1), Touch X (-1..1), Touch Y (-1..1), Touch count, Pinch (1 = none), Twist (deg), Pan X, Pan Y, Compass heading (deg), Position X (m), Position Y (m), Position Z (m), Tap (1 for a moment), Object rotate XYZ, Rotation rate XYZ, Acceleration XYZ and Position XYZ (m): wire the ones you need into the nodes that use them.

## In more detail

Replaced by Phone Link for a phone linked by QR code (one code for picture and movement). This old node still works in saved projects, and is still the way to read the sensors of the phone or tablet the app runs on (Sensors from: This device).

## Settings

- **Session**: Text.
- **Live tick**: Text.
- **Recorded take**: Set it in the panel and watch what changes.
- **Sensors from**: Linked phone: a second phone linked by QR code (needs the desktop app or LAN mode). This device: the motion sensors of the phone or tablet this app is running on. Nothing leaves the device. Choices: Linked phone; This device. Starts as Linked phone.
- **Source**: Live reads the phone. Recorded plays the take you recorded: no phone needed, and exports reproduce it exactly. Choices: Live; Recorded take. Starts as Live.
- **Angles**: Relative: the pose you recentered at is 0 (use Recenter). Absolute: referenced to north by the compass (needs Android Chrome, or iPhone with the compass); falls back to relative when the phone has none. Choices: Relative to Recenter; Absolute. Starts as Relative to Recenter.
- **Smoothing**: Live only. 0 = raw sensor; higher removes shake with a little lag (one-euro filter: it speeds up on fast moves). Starts at 0.25. Goes from 0 to 1.
- **Gain X**: Pitch sensitivity. Starts at 1. Goes from -10 to 10.
- **Gain Y**: Yaw sensitivity. Starts at 1. Goes from -10 to 10.
- **Gain Z**: Roll sensitivity. Starts at 1. Goes from -10 to 10.
- **Invert X** _(advanced)_: A switch, off to start with.
- **Invert Y** _(advanced)_: A switch, off to start with.
- **Invert Z** _(advanced)_: A switch, off to start with.
- **Dead zone**: Angles smaller than this read 0 (the rest is rescaled). Starts at 0 degrees. Goes from 0 to 45.
- **Limit angles to ±**: 0 = no limit. Starts at 0 degrees. Goes from 0 to 360.
- **Full tilt**: How far the phone tilts for Tilt X / Y to reach ±1. Starts at 45 degrees. Goes from 5 to 180.
- **Shake boost**: Starts at 1. Goes from 0 to 10.
- **Loop take** _(advanced)_: The take repeats; smoothing wraps around the seam. A switch, off to start with.
- **Loop blend** _(advanced)_: Fades the last frames into the first so the loop has no jump. Shortens the take by this much. Starts at 12. Goes from 0 to 120, whole numbers only.
- **Take smoothing** _(advanced)_: Smooths the recorded take (zero lag: the move is not delayed). 0 = as recorded. "Smooth take" bakes it in; "Reset to raw" undoes the bake. Starts at 0. Goes from 0 to 1.
- **Keep fast moves** _(advanced)_: Smooth small jitter more than large deliberate motion. Starts at 0. Goes from 0 to 1.
- **Repeat the take** _(advanced)_: Play the take again from the start when it ends (otherwise it holds its last pose). A switch, off to start with.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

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
- [Tap (1 for a moment)](../wires/number.md): A single number.
- [Object rotate XYZ](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Rotation rate XYZ](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Acceleration XYZ](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Position XYZ (m)](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.

## Connect next

- [AR Camera](ar-camera.md)
- [Camera In](camera-in.md)
- [Phone 3D Camera Rig](phone-camera-rig.md)
