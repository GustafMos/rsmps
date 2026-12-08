# Release test checklists

These pages are for checking RSMPS before each release. Each one covers a kind of work: motion graphics, graphic design, 3D, games, video and sound. Each has 10 to 15 steps.

On a phone or any browser, open the beta at https://gustafmos.github.io/rsmps/beta/ (it keeps its own projects, separate from the normal web app).

## How to use them

1. Open one checklist page.
2. Do each step in order. Read "You should see" and compare it with what you get.
3. Tick the Desktop column for the desktop version and the Phone column for the phone. Change `[ ]` to `[x]`.
4. Steps marked "(desktop app only)" do not exist on the phone. Leave the Phone box empty for those.
5. If a step fails, fill in the [Beta problem form](https://github.com/GustafMos/rsmps/issues/new?template=beta-bug.yml). Name the checklist and the step number, for example "sound.md, step 10".

## The checklists

- [Motion graphics](motion.md)
- [Graphic design](graphic.md)
- [3D](3d.md)
- [Games](games.md)
- [Video](video.md)
- [Sound](sound.md)

## New in this beta

- Beta 1: turn on Settings > General > Get beta updates (desktop app) and check for updates.
- Beta 2:
  1. Right-click (long-press on a phone) a node, a wire, the empty graph, the viewer and a setting. You get the app's own menu, never the browser's.
  2. In any of those menus choose **What's this?**. The handbook opens on that thing's page.
  3. Add a Shape. Tap the diamond beside X at 0 s, move the play head to 2 s, change X, tap the diamond again. Press Play: the shape moves.
  4. Select the Shape and drag its box in the viewer: move it, size it from a corner, turn it with the round handle. Try with a finger on a phone.
  5. Add a Gradient, tap + on one color, and wire a picture (for example a Noise) into the new socket. The gradient fades into the picture. Try each **Blend through** choice.
  6. Drop a Color node's output onto a picture node's output. You get a Stack Layers.
  7. Drag a wire out of a color setting onto empty graph and let go. A Color node appears, wired in.
  8. Add a 3D Object: the node shows only a few dots. Press **Show all inputs**. Drag a wire near it: the matching input opens.
  9. On a phone: tap a collapsed node's title (it opens), and open the video editor to trim and move a clip.
- Beta 3:
  1. On a phone open https://gustafmos.github.io/rsmps/beta/ , add a Microphone wired to an Audio Output, tap **Mic** in the bottom bar and allow. The node says "Listening" and you hear yourself.
  2. Select a picture node and add a Color: it lands on top in a Stack Layers, the same size as the picture.
  3. Stack a Color through a Transform over a portrait clip with Top size "Fit in": the color covers the whole clip.
  4. Key a Shape's X, move the play head, drag the shape in the viewer: it moves and a key is added.
  5. Select a node: the small action tab sits on top of it and doesn't cover other nodes.
- Beta 4: add a Gradient, add a few colors with "+ add color", and wire pictures into some of the color rows' dots. Each row shows the picture's name; reorder colors in the inspector and the wires follow.
- Beta 5: wire pictures of a different shape into a Color Cycle's color rows, then try each **Picture fit** (Advanced settings): Stretch, Fill, and Fit inside (clear edges show what is under it).
- Beta 6: play a project at 25 fps, set FPS to 120, then back to 25. It plays as smoothly and sharply as before the change.
- Beta 7: in Chrome or Edge, add Screen Capture, tick Include sound, press Choose what to capture and pick a tab playing music (or Entire screen with Also share system audio on). Wire Sound into a Recorder and an Audio Output, then press Record on the Recorder without pressing Enable audio first: the clip has sound. In Firefox the node says it can't share sound.
