# Stream In

_Input_

Shows a picture from a web address: a camera snapshot, a phone camera app, a live stream ending in .m3u8, or a video file.

## How to use

1. Paste the address into URL. Type stays on Auto, which picks the right kind from the address.
2. If the picture does not show, read the message on the node: the website must allow other sites to read it (CORS), and on an https page the address must be https too.
3. Twitch, YouTube, Kick, Facebook, Instagram and TikTok links are web pages, not stream addresses: play them in a browser window and use the Screen Capture node on that window. An overlay or alert link is a web page too: use the Browser Source node in the desktop app.
4. rtsp:// camera addresses do not work in a browser. Use the camera's MJPEG or snapshot address, or a converter that makes a .m3u8 live stream.

## In more detail

Picture from a web address: a snapshot URL refreshed every few seconds, an MJPEG stream (e.g. a phone "IP webcam" app), a live stream ending in .m3u8 or a video file. Twitch, YouTube and similar web pages do not work here: use Screen Capture for those. The server must allow other sites to read it (CORS headers), and on an https page the address must be https. Live preview only.

## Settings

- **URL**: http(s)://… A picture, MJPEG, a live .m3u8 stream or a video file. The server must allow other sites (CORS). Twitch / YouTube pages do not work: use Screen Capture. Text.
- **Type**: Choices: Auto; Picture, refreshed; MJPEG stream; Video file; Live .m3u8 stream. Starts as Auto.
- **Refresh every**: Starts at 2 seconds. Goes from 0.1 to 3600.
- **Live tick**: Text.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Known limitations

Live preview only: an export has no live picture. Record it first, then use the clip in a Media In.

## Connect next

- [Browser Source](webpage-in.md)
- [Screen Capture](screen-in.md)
- [Camera In](camera-in.md)
