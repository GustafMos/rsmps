# Browser Source

_Input_

Shows a web page as a live picture, with its sound. Made for stream alert overlays: the page stays see-through, so you can lay it over your camera.

## How to use

1. Add Browser Source and paste the overlay link into URL. The page appears right away (desktop app only).
2. Wire Image to a Merge, with your camera below and Browser Source on top. A see-through page lets the camera show through.
3. Wire Sound to an Audio Output node, so the alert sounds go to your stream. The page makes no sound on the computer outside RSMPS.
4. Stuck or blank? Press Reload page. To try an alert, use the "send test alert" button on the site that made the overlay.

## In more detail

Shows a web page as a live picture with its sound: a stream alert overlay, a chat box, a clock, any page that moves. A page with a see-through background stays see-through, so you can put it over your camera. Desktop app only. Live preview only.

## Settings

- **URL**: The address of the page, for example your alert overlay link. http:// or https://. Text.
- **Size**: How big the page is drawn, like the size of a browser tab. Match project uses the picture size of your project. Choices: Match project; 1280 x 720; 1920 x 1080; Custom. Starts as Match project.
- **Frame rate**: How many pictures per second to take of the page. Lower is lighter on the computer. Choices: 15 fps; 30 fps; 60 fps. Starts as 30 fps.
- **Freeze**: Hold the current picture. A switch, off to start with.
- **Custom CSS** _(advanced)_: Extra style rules added to the page every time it loads, for example "body { zoom: 1.2 }". Leave empty for none. Text.
- **Zoom** _(advanced)_: Make the page bigger or smaller, like zooming a browser tab. Starts at 1. Goes from 0.25 to 5.
- **Transparent** _(advanced)_: On: parts of the page without a background are see-through. Off: they are white. A switch, on to start with.
- **Custom width** _(advanced)_: Used when Size is Custom. Starts at 1280. Goes from 16 to 3840.
- **Custom height** _(advanced)_: Used when Size is Custom. Starts at 720. Goes from 16 to 2160.
- **Sound level** _(advanced)_: Starts at 0 dB. Goes from -40 to 40.
- **Hear it** _(advanced)_: On: the Sound output is audible. Off: it is silent. A switch, on to start with.
- **Noise gate**: A switch, off to start with.
- **Gate level**: Starts at -50 dB. Goes from -90 to -10.
- **Live tick**: Text.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Sound](../wires/audio.md): Sound.

## Known limitations

Works only in the desktop app: a web page is not allowed to draw another site.

Live preview only: it cannot be exported or recorded.

At most 8 web pages at once.

## Connect next

- [Merge](merge.md)
- [Camera In](camera-in.md)
- [Screen Capture](screen-in.md)

## See it working

These templates use it. Open one and press play.

- **Stream alerts over your camera** (template): Your webcam with a stream alerts overlay on top, and the alert sounds sent to the Audio Output. Paste your overlay link into URL on Browser Source. Desktop app only.
