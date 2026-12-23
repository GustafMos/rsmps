# Camera In

_Input_

Live picture from a webcam, the camera of this phone or tablet, or another capture device (not the 3D camera; see 3D Camera). Needs camera permission.

## How to use

1. Add it, then press Play (Space): the camera starts when playback starts. It needs no wires: it makes a picture by itself.
2. Pick the device in Camera. Change Side, Resolution and Frame rate in the panel until it looks right.
3. Its outputs are Image, Sound and Silent tap (always live): wire the ones you need into the nodes that use them.

## In more detail

Live picture from a webcam, the camera of this phone or tablet, or another capture device (not the 3D camera; see 3D Camera). Needs camera permission. Live preview only: to export, record it first.

## Settings

- **Camera**: Automatic opens the camera that Side (below) asks for. Pick a camera from the list to use exactly that one: the side is then set by the chosen camera, so Side is hidden. Two Camera In nodes that pick the same camera share one picture. Use Name this camera in Camera controls to give a camera a name you recognise. A device chosen from the ones connected to this computer.
- **Side**: On a phone or tablet: which of its own cameras to open. Used while Camera is on Automatic; a camera picked from the list sets the side by itself. The back camera is never mirrored. Choices: Any; Back camera; Front camera. Starts as Any.
- **Resolution**: Auto: the sharpest the camera gives, up to 1920 × 1080. Pick a smaller size if the project runs slowly. Choices: Auto; 640 × 480; 1280 × 720; 1920 × 1080. Starts as Auto.
- **Frame rate**: How many pictures per second to ask the camera for. Match project asks for the project frame rate. A rate the camera cannot do is replaced by the nearest one it can; the inspector shows what it really delivers. The picture is shown at the project frame rate at most. Choices: Auto; Match project; 24 fps; 25 fps; 30 fps; 50 fps; 60 fps. Starts as Auto.
- **When cameras clash** _(advanced)_: Many phone browsers can open only one camera at a time. Take turns: the page keeps one camera (the main one) open, and now and then closes it for a moment to take a new picture from each other camera. Every Camera In keeps showing its last picture meanwhile, and the main camera freezes for a moment during each visit. Always take turns does this even when the phone could run both. Stop with a message: the Camera In shows an error instead. Choices: Take turns; Always take turns; Stop with a message. Starts as Take turns.
- **Role** _(advanced)_: Only matters when cameras take turns. The main camera stays live; a visited camera gets a new picture now and then. Automatic: the Camera In whose settings you are looking at is the main one, otherwise the one that started first. If two Webcams both say Main camera, the one that started first wins and the other says so in its settings. Choices: Automatic; Main camera; Visited camera. Starts as Automatic.
- **Refresh every** _(advanced)_: How often a visited camera gets a new picture, in seconds. Each visited camera uses its own value; the main camera ignores it. 0 means only when you press Refresh now (the first picture is still taken once by itself). Each visit pauses the main camera for about a second. Starts at 5 seconds. Goes from 0 to 120.
- **Settle frames** _(advanced)_: How many pictures to let go by after a visited camera opens before one is kept, so the exposure has settled and the picture is not dark. More is brighter but makes each visit longer. Starts at 3. Goes from 0 to 30.
- **Mirror**: Flip horizontally, like a mirror (natural for a front camera). A switch, on to start with.
- **Freeze**: Hold the current frame. A switch, off to start with.
- **Zoom**: Uses the zoom of the camera itself when it has one (see Camera controls below for its range), otherwise the picture is cropped and enlarged about the centre. Never below 1x on a camera without zoom. Starts at 1. Goes from 0.5 to 30.
- **Exposure comp.**: Make the picture brighter or darker, in stops. Only for cameras that offer it; limited to the range of the camera. Starts at 0. Goes from -8 to 8.
- **Focus distance** _(advanced)_: 0 is nearest, 1 is farthest. Used only while Focus is set to Manual in Camera controls below. Starts at 0.5. Goes from 0 to 1.
- **Colour temperature** _(advanced)_: In kelvin: low is warm, high is cool. Used only while White balance is set to Manual in Camera controls below. Starts at 5000. Goes from 2000 to 10000.
- **Camera extras** _(advanced)_: Text.
- **Microphone** _(advanced)_: The microphone for this camera's sound. It is opened (and asked permission for) only once one of the sound outputs is wired. A device chosen from the ones connected to this computer.
- **Input gain** _(advanced)_: Starts at 0 dB. Goes from -40 to 40.
- **Hear it** _(advanced)_: Play the camera's microphone on your speakers too. Off: it still goes through your effects to the Audio Output, the stream and recordings, you just don't hear it (no echo). A switch, off to start with.
- **Noise gate** _(advanced)_: A switch, off to start with.
- **Gate level** _(advanced)_: Starts at -50 dB. Goes from -90 to -10.
- **Live tick**: Text.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Sound](../wires/audio.md): Sound.
- [Silent tap (always live)](../wires/audio.md): Sound.

## Known limitations

Live preview only: an export has no live picture. Record it first, then use the clip in a Media In.

A recording made from it has the picture only, no sound.

## Connect next

- [Phone Camera](phone-camera.md)
- [AR Camera](ar-camera.md)
- [Phone 3D Camera Rig](phone-camera-rig.md)

## See it working

These templates use it. Open one and press play.

- **Picture in picture** (template): Your screen or a window fills the picture with your webcam small in the corner, like a streamer. Select Screen Capture and press Choose what to capture. Move the webcam in the Transform node.
- **Stream alerts over your camera** (template): Your webcam with a stream alerts overlay on top, and the alert sounds sent to the Audio Output. Paste your overlay link into URL on Browser Source. Desktop app only.
- **Rain on your camera** (template): It rains in your room: drops splash on you and the floor and pass behind you, using live depth. Allow the camera and press play.
