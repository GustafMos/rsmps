# Golden projects

A pull request that changes a picture by accident must be stopped. About two dozen small projects (one per kind of work and per big node
family) are stored in `tests/golden/projects/`. Every run draws each one small (160 px wide) at its first frame and its middle frame and
compares the result with what was stored in `tests/golden/expected/`:

- `<name>.json`: the coarse look (the average colour of each cell of a 16 x 16 grid) of each checked frame. The test compares this, with a small
  tolerance, because a different graphics driver rounds a little differently without changing the picture.
- `<name>.png`: a small picture of the same frames, only for people to look at.

The check is the `golden` job in CI (`npm run golden`). The normal `npm test` skips it so it does not run twice.

## When it fails

The message names the project, the frame and how big the change is. Open the project's `.png` in `tests/golden/expected/`.

- If the change is a mistake, fix the code.
- If the change is on purpose, run `npm run golden:update` and commit the changed files in `tests/golden/`. The new pictures then show in the
  pull request, so a reviewer can see exactly what changed.

`npm run golden:update` needs the same graphics driver as CI uses (software Vulkan, Mesa lavapipe). On a normal computer with a real
GPU the numbers differ a little; the tolerance covers that for checking, but record new values the way CI draws them when you can.

## Adding a project

1. Add a line to `GOLDEN` in `src/golden/golden-lib.ts`: a name, what it covers, and where it comes from: a template id from
   `src/io/templates.ts`, or a small graph written in `src/golden/handmade.ts`.
2. Run `npm run golden:update`. It writes `tests/golden/projects/<name>.json` (the graph as the app saves it) and the expected files.
3. Look at the new `.png`. It should show something (not black or empty).
4. Commit the new files.

Keep a golden project free of anything that is not the same every time: no camera, no AI model, no random seed that is not fixed, no
media files. Text is drawn with a stand-in font (`goldenHost`) so it looks the same on every machine.
