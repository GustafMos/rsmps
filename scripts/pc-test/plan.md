# PC test session plan

For the Claude thread that runs it. Written 2026-12-22, build states updated 05:10 UTC. Session: Dec 22 or 23, when the owner is at the PC.
Part A (Claude alone) is about 90 minutes of machine time. Part B (Bálint's hands, eyes, ears, camera) is about 40 minutes. If time is short, do A1, A2, A3 and B1, B2.

## Before the session

All pull requests this plan names are merged into main, on which this branch is built.

## Setup on the PC (Claude, about 15 minutes)

1. Ask for a new empty folder, for example `Documents\rsmps-test`. Do not use the gomoku folder, which is the only one listed now. Copy this folder's `measure.mjs` and `projects/` into it while folder access is on, because the PC cannot see the project's shared folder. Then start Remote Control there: starting it turns folder access off.
2. Needs Node 20 or newer and git. If either is missing, ask before installing.
3. ```
   git clone https://github.com/GustafMos/rsmps && cd rsmps && npm ci && npm run gen
   set VITE_RSMPS_QA=1 && npx vite build --outDir ../qa --emptyOutDir
   cd .. && npm init -y && npm i playwright-core
   ```
   `set` is for cmd; in PowerShell use `$env:VITE_RSMPS_QA='1'`. If the build runs out of memory, set `NODE_OPTIONS=--max-old-space-size=6144`.
4. The live project is private. the owner saves it from the app (File, save project) into the test folder as `live.json`. Never put it in the git folder; delete the copy at the end.
5. AI models, once: `node measure.mjs --setup --profile prof --dist qa --browser <brave.exe>`. In the window that opens: Plugins, AI models, download Depth Anything V2 Small. Close the window. Reuse `--profile prof` and the same port in every later run.
6. Record: graphics card and driver, Windows version, RAM, monitor size and refresh rate, laptop on mains or battery, RSMPS commit. Close other heavy programs. On a laptop with two graphics cards, check that the printed card name is the fast one.

### How to read the numbers

`node measure.mjs --profile prof --dist qa --browser <brave.exe> --out results/<name> [--camera clip.y4m] projects/a.json projects/a.json@crt-display.glowQuality=precise`

- It plays each project twice, saves a screenshot and `results.json`, and prints fps, longest gap, picture size and slowest nodes. The second pass includes graphics card time: use it for the node table, not for fps.
- **Always write the picture size next to the fps.** The player shrinks the picture to keep up, so 30 fps at 480x270 of 1920x1080 is a fail. Repeat any result that is not at full size with a bigger viewer.
- "Saved frames" above 0% means some frames were replayed from memory. Then judge by the ms, not the fps.
- Run each comparison three times, alternating the two settings, and use the middle value. Ignore differences under 10%.
- Without `--camera` it uses the real webcam. For A/B tests use one recorded clip of a person, so both runs see the same thing. Make it with ffmpeg from a short clip the owner provides: `ffmpeg -i clip.mp4 -t 8 -vf scale=1280:720,format=yuv420p clip.y4m`.
- The QA build shows an "older version" dialog that says "Demo". It exists only in QA builds; the script closes it. Not a bug.
- The script was tried in the cloud on software graphics, up to the quick-guess depth. It has not run on Windows or in Brave, and Person Mask and Simulate Points were too slow to finish there.

## Part A: Claude runs and measures alone

### A1. Live project speed (first: this is the main complaint)
1. Graphics cost, no camera needed. In the rsmps folder, with `PROJECT_BENCH` = full path of `live.json`:
   `npx vitest run src/bench/project-bench.test.ts --disable-console-intercept`, at `BENCH_PROXY=1`, then with `BENCH_BYPASS=render-scale` (the project renders at 25% through that node; this shows full 1080p).
   Good: under 40 ms per frame as saved; under 55 ms (18 fps, the project's chosen rate) at full 1080p means the scaling is no longer needed. The cloud figure was 200 to 250 ms on software graphics.
2. In Brave and in the native app: B1, because it needs the phone, the screen picker and the microphone.
3. CRT: `live-crt.json` against `@crt-display.glowQuality=precise`. The live project has no CRT Display, so this is separate.
   Good: 30 fps at full size on Fast. Fast clearly cheaper than Precise. Compare screenshots: no visible difference at normal size.
4. Image to 3D: `live-image-to-3d.json` against `@image-to-3d.resolution=1024`. (0, the default, stops at 256 on live pictures.)
   Good: 30 fps at full size on the default. Note whether 1024 also holds 30: if so, the cap can be raised.

### A2. Live Depth, rain, smoke, points
| Run | Good |
|---|---|
| `live-depth.json`, then `@depth-live.size=252` and `=518` | The node says **on the GPU**. Picture at 30 fps on Medium. If it says "via the processor, slower", copy the console lines from `results.json`: they hold the reason. |
| `camera-rain.json` | 30 fps at full size; no gap over 100 ms after the first 3 seconds |
| `camera-smoke.json` | Same. If it fails, again with `@smoke-from-depth.detail=phone` (150,000 particles instead of 400,000) |
| `live-points-wall.json` (PR 424) | 30 fps. Points react to the person as they move, not to the first frame |

Also run `POINTS_BENCH=1 npx vitest run src/bench/points-wall.bench.test.ts` (PR 424). Good: changing picture under 8 ms per frame. Known and not fixed: a live camera wired into **Born from** restarts the simulation every frame. PR 427 is meant to fix this: if it is merged, check that the points keep moving instead.

### A3. Exact frames and held masks (PR 420)
1. `play-echo.json` and `play-infinite-zoom.json`. Good: 30 fps at full size, no gap over 100 ms after the first loop, and none at the loop's restart.
2. Speed cost of holding: `live-person-mask.json` against `@person-mask.holdPicture=false`, with the clip. Good: under 1 ms difference. Whether the edge fits the hand is judged in B2.
3. `EXACT_BENCH=1 npx vitest run src/bench/exact-playback.bench.test.ts` and `HOLD_BENCH=1 npx vitest run src/bench/live-hold.bench.test.ts`. Good: "exact" within 1.5 times the ms of "nearest" when no frames are skipped.

### A4. Goggles (PR 423)
`goggles-in-the-rain.json`, normal and `@scene-3d.raytraced=true`. It needs a build of that PR or later.
- Normal: 24 fps or more while playing. Arms visible through frosted lenses, drops bead on the rims, water does not pass through the glass.
- Raytraced is measured **paused**, because playback does not raytrace. Read the node line "done · 16 samples · N ms each". Good: 16 samples in under 5 seconds, card stays responsive. Screenshot both views.
- Soft model: 3D Object, Do more, Soft model, play. Good: 24 fps, squashes and recovers, no explosion, keeps its material.

### A5. Raytracing, cloth, Scope Waterfall
- `raytraced.json` and `donut-sprinkles.json@scene-3d.raytraced=true`, paused: same reading as A4. The 2 to 4 seconds for 64 samples at 1080p in the plan was an estimate; replace it with the measured figure. Orbit the view: it says "moving", follows the hand, then sharpens.
- `flag-in-the-wind.json`, `caped-hero.json`. Good: 25 fps after the first loop, no cloth through the body or pole, no shaking. Neural cloth is switched off: do not test it.
- `scope-waterfall.json`: this has a generated tone. Good: 24 fps at full size, no hitch at the loop. Then `WATERFALL_BENCH=1 npx vitest run src/bench/scope-waterfall.bench.test.ts`.

### A6. Planar Track, Match Move, Paint Out
`replace-a-screen.json` and `paint-out-a-passer-by.json` in the window opened with `--setup`: press Track, play, check that the bars stay on the surface and the ball is gone. Note tracking ms per frame. This only proves it works on this PC; the real test is B4.

### A7. Native app, Brave, simulated phone
- **Native app** (needs an installer, see above): it is the everyday app with the owner's own projects, so make new projects and leave the rest alone. Open the project files from A1 to A4 there, use viewer "..." menu, Performance readout, Copy performance report. Good: within 15% of Brave. `npm run desktop:smoke` tests the packaged build separately.
- **Brave**: the runs above use a clean profile. Then once in normal Brave at https://gustafmos.github.io/rsmps/beta/, because its privacy shields may hide the card name or block the camera. Good: starts, same fps, no blocked feature.
- **Simulated Android**: use Playwright's phone size with touch, 390x844. It checks layout and touch: 40 px targets, nothing over the picture, Speed panel starts as one line. An Android emulator is optional, only if one is already installed. **Neither gives a true phone speed.** That is B6.

## Afterwards
- Write `results.md` in this folder: one table (test, build, card, picture size, fps or ms, pass or fail) plus screenshots. Update the topic notes that say "never run on a real card".
- A fail becomes one short item for the thread that owns the feature, with numbers and console lines. Fix nothing during the session.
- Delete `live.json`, camera clips, any copied footage and the browser profile from the PC. Ask before removing anything else.

The "good" figures are targets set for this plan, not promises made earlier, apart from 18 fps, which is the live project's own rate.
`make-projects.mjs` is the script that made `projects/`; paths in it are for the cloud container.
