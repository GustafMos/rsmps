# Live test

Streams the real desktop app to a receiver on this computer (`127.0.0.1` only), records what arrives and scores it against the clean
picture. No stream key and no network are needed.

## Prepare (once, and after changing the app)

From the repository folder:

```
npm ci
npm i --no-save playwright
npm run gen
npx vite build                      (with VITE_RSMPS_QA=1 set, see below)
node crowd-relay/scripts/build-phone.mjs
node desktop/scripts/make-icons.mjs
node desktop/scripts/bundle-modules.mjs
node desktop/scripts/stage.mjs
```

Then copy `desktop/build` to `.desktop-stage/build`. Setting the variable: PowerShell `$env:VITE_RSMPS_QA=1`, bash
`export VITE_RSMPS_QA=1`.

You also need an FFmpeg with **libvmaf** (the check is made at start). The same FFmpeg is put first in the app's PATH (so it also
encodes the stream) and is the receiver. On Windows the file must be called `ffmpeg.exe`.

## Run

Windows (PowerShell):

```
node scripts/live-test/run.mjs --ffmpeg C:\ffmpeg\bin\ffmpeg.exe --out C:\live-test --quality 720p30,1080p60 --kbps 0,6000 --full
```

Linux with a graphics card:

```
node scripts/live-test/run.mjs --ffmpeg /path/to/ffmpeg --out /tmp/live-test
```

Linux without a graphics card (container, CI): add `--software-gpu`, else the app's picture can stay empty.

```
xvfb-run -a -s "-screen 0 1920x1200x24" node scripts/live-test/run.mjs --ffmpeg /path/to/ffmpeg --software-gpu --out /tmp/live-test
```

Leave the app window alone while it runs: a hidden or minimised window stops drawing.

## Options

Comma lists run every combination, one case after another.

| Option | Default | Meaning |
|---|---|---|
| `--project a.json` | `demo-project.json` | an RSMPS graph (JSON, no media files) |
| `--app folder` | `.desktop-stage` | the app folder |
| `--electron path` | the one in `node_modules` | |
| `--quality` | `720p30` | `720p30 720p60 1080p30 1080p60 v720p30` |
| `--kbps` | `0` | video bitrate; `0` = the app's suggestion |
| `--preview` | `auto` | preview scale: `auto` or up to `1` |
| `--view` | `output` | `other` = the viewer shows the most upstream node, the Output is rendered on its own (the preview scale then does not apply to the stream) |
| `--seconds` | `20` | measured time, after 4 s of warm-up |
| `--camera clip.y4m` | | Chromium's fake camera; the project needs a live input node that is switched on |
| `--window` | `1600x1000` | app window size (it limits the preview scale) |
| `--full` | off | also score against the Output rendered at full size (projects without live inputs) |
| `--software-gpu` | off | draw with SwiftShader |

## Result

`report.md` (table and one side-by-side picture per case) and `results.json`. Each case folder keeps `arrived.mkv`, the app's own
recording (`first-encode.*`) and the clean pictures. A failed case has `failed.png`, a screenshot of the app.

- **Picture quality 0-100** is VMAF. Even a picture against itself gives about 97, so losses are counted from that.
- **First encode** is the app's recording, **second encode** is FFmpeg's, **preview size** is what rendering below full size costs.
- A 16 pixel strip at the top of the streamed picture carries the frame number. It is cut off before scoring.
- The project loops while testing (Live mode off), so that `--full` can render the same frames again.

## Tests

```
npx vitest run scripts/live-test
```
