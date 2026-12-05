# Animation library data

`public/animations/quaternius-ual.bin` and `quaternius-ual.json` hold the ready-made human moves of the Animation and Walk and Run nodes.
They are made from the **Universal Animation Library** (Standard) by **Quaternius**, released under **CC0 1.0** (public domain), published
at <https://opengameart.org/content/universal-animation-library> (the Godot download, `AnimationLibrary_Godot_Standard.glb`, with its
`License.txt`). The `.glb` itself is **not** in this repository (6.6 MB); download it again to rebuild the data.

## Rebuild

```
npx tsx scripts/animations/convert.ts /path/to/AnimationLibrary_Godot_Standard.glb
```

The script reads the file with the app's own model parser (`src/engine/lib/gen-model-load.ts`), samples every move listed in
`CLIP_SOURCES` (`src/engine/lib/anim-library.ts`, the one list of moves with their friendly names and groups) at 30 frames a second, and
turns each frame's bone positions into the 33 body points the Body Pose node uses: hip-centred, in the character's own frame (it faces
+z), then in the stored left/right convention `toStored` documents. Moving the body along (root motion, including the `_RM` moves) is
dropped; the height of the hips above their rest height is kept per frame (`hipsLift`) so crouching, sitting and rolling lower the body.
`A_TPose` is skipped, and `Roll_RM` / `Sword_Attack_RM` are not listed because they equal `Roll` / `Sword_Attack` once the body is hip-centred.

## Files

- `quaternius-ual.bin`: Int16 little endian, millimetres, 100 values per frame (33 points x x,y,z, then the hips lift), clips one after another.
- `quaternius-ual.json`: `{ version, unit, frameValues, clips: [{ id, name, group, loop, fps, frames, offset }] }`; `offset` counts Int16 values.

A test (`src/engine/lib/anim-library.test.ts`) checks that the files match `CLIP_SOURCES`. Changing the list means running the command again.
