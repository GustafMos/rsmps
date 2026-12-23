# Recorder

_Time_

Records the picture (and sound) that go through it into a clip in Media, and passes the picture on unchanged.

## How to use

1. Wire the picture you want to record into Image. The node can sit anywhere in a chain.
2. Wire a sound into Sound, or leave it empty to record the sound that is playing.
3. Open its settings and press Record. The finished clip appears in Media.
4. Press the camera button next to Record to save one picture.

## Needs to be wired

- **Image** _(needed)_: The picture to record.

## In more detail

Records the picture wired into it, live, with the sound wired into it (or the sound that is playing), into a clip in Media. Passes the picture on unchanged, so it can sit anywhere in a chain. Press Record in its settings to make a clip, or the camera button to save one picture.

## Settings

- **Recording mode**: Smooth, effects after: records the camera itself at its full frame rate and renders the effects onto it when you stop. The clip is smooth even when the preview stutters; the rendering takes a while. As seen, instant: records exactly what the viewer shows, stutters included; changes you make while recording are in the clip. Automatic: smooth when a camera or live stream feeds the Recorder, as seen otherwise. Choices: Automatic; Smooth, effects after; As seen, instant. Starts as Automatic.
- **Render quality**: Best: when you stop, the clip is made with every node at its finest settings, however low you set them to keep the preview smooth; it takes longer. Switch a node off in the list to keep its setting, when the low quality is the look. Same as preview: made with exactly the settings you have now, quicker. Choices: Best; Same as preview. Starts as Best.
- **When you stop**: Make the clip renders it right away. Open new project: skips the rendering and opens a copy of this project where the camera is replaced by the clip it recorded, so you can change effects and export at the best quality later. Choices: Make the clip; Open new project. Starts as Make the clip.
- **While recording**: Time runs on: the clock keeps going until you stop, so effects keep changing instead of repeating every loop (the project plays with Loop off; movements that are a cycle by nature, like a spin, still come round). Loop the project: plays as usual, repeating at the project length. Choices: Time runs on; Loop the project. Starts as Time runs on.
- **Record sound**: With a sound wired into this node: records exactly that sound, whether or not you also hear it. With nothing wired in: records the sound that is playing (what the Audio Output plays). Needs audio to be on: Enable audio. A switch, on to start with.
- **Save as a file**: When you stop, the clip is also saved as a video file on this device (the Downloads folder), ready to share. It is added to Media either way. A switch, on to start with.
- **Clip size**: Longest side of the clip. As seen: the recording is what the viewer shows, so a low preview scale gives a soft clip: raise it for a sharp one. Smooth: the clip is rendered at full quality whatever the preview scale is. Choices: Up to 1280 px; Up to 1920 px; Up to 3840 px. Starts as Up to 1920 px.
- **Picture quality**: How much data the clip gets. It is picked from the clip size and frame rate for you. High keeps camera detail clean. Best is for grainy or busy pictures and fast motion; the files are almost twice as big. Smaller files may look blocky. A recording stops by itself at 1.5 GB: at 1920 x 1080 and 25 pictures a second that is roughly 9 minutes on High and roughly 5 minutes on Best. Choices: High; Best, bigger files; Smaller files. Starts as High.
- **Keep raw clips**: Smooth recordings: the untouched camera clips stay in Media after the clip is rendered, so you can put them in a Media In and try other effects on the same take. Off: they are removed once the clip is made (they are always kept when rendering fails or is cancelled). A switch, on to start with.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Sound](../wires/audio.md) _(optional)_: Sound.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Sound](../wires/audio.md): Sound.

## Connect next

- [Media In](media-in.md)
- [Output](image-out.md)
