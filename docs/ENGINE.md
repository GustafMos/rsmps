# RSMPS engine v2 — how to build on it

Read this before touching `src/engine`. It is short on purpose.

## The idea

A graph is a set of **nodes** joined by **wires**. A node is a pure function:

```
outputs = render(params, values on its input sockets, frame context)
```

A node knows nothing else. It cannot see the graph, other nodes, the UI, files or the DOM.
Everything it may use arrives through `ctx`. Data really flows through wires: an effect placed
after another effect processes that effect's result. There is no hidden global pipeline.

```
src/engine/
  types.ts        the contract (sockets, params, ctx, graph document)   KERNEL
  define.ts       defineNode(), Registry, connection rules              KERNEL
  engine.ts       lazy cached evaluator                                 KERNEL
  graph.ts        pure graph-editing helpers                            KERNEL
  gpu/gpu.ts      one device, texture pool, pass() helper               KERNEL
  gpu/prelude.ts  WGSL helpers available in every shader                KERNEL
  testing.ts      test harness (real GPU, headless)                     KERNEL
  nodes/<category>/<id>.node.ts     one file per node, auto-registered
  nodes/<category>/<id>.test.ts     its test
  lib/            shared helpers used by several nodes
  audio/          stream-domain engine (audio + MIDI)
src/io/           files, decode, playback, export (implements Host)
src/ui/           React UI, generated from node definitions
src/cli/          headless renderer
```

**Do not edit KERNEL files** unless your task says so. If the kernel is missing something, work
around it and say so in your report.

## Adding a node = adding one file

Create `src/engine/nodes/<category>/<id>.node.ts` with a default export. Nothing else to register:
the add-menu entry, search, inspector controls, sockets, node color and docs come from the definition.

```ts
import { defineNode } from '../../define';

export default defineNode({
  id: 'vignette',                       // kebab-case, never rename once shipped
  title: 'Vignette',
  category: 'stylize',                  // see CATEGORIES in types.ts
  description: 'Darkens the corners.',
  keywords: ['corner', 'lens'],
  inputs: { image: { type: 'image', required: true } },
  outputs: { image: { type: 'image' } },
  maskable: true,                       // kernel adds Mask input + Mix slider and applies them
  params: {
    amount: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01 },
    radius: { type: 'number', default: 300, min: 0, max: 2000, unit: 'px' },
  },
  render(ctx) {
    const image = ctx.gpu.pass({
      size: ctx.in.image,               // same size and unit as the input
      textures: { src: ctx.in.image },
      uniforms: { amount: ctx.params.amount, radius: ctx.params.radius },
      wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f {
        let c = textureSampleLevel(src, smpNearest, uv, 0.0);
        let d = distance(px, u.size * 0.5);
        return c * (1.0 - u.amount * smoothstep(u.radius, u.radius * 2.0, d));
      }`,
    });
    return { image };
  },
});
```

Exemplars to copy from (read the one closest to your node first):

| Pattern | File |
| --- | --- |
| one-pass filter | `nodes/color/color-adjust.node.ts` |
| multi-pass filter with a length | `nodes/filter/blur.node.ts` |
| animated generator that loops | `nodes/generate/noise.node.ts` |
| two images of different sizes | `nodes/composite/merge.node.ts` |
| source reading assets, batch aware | `nodes/input/media-in.node.ts` |
| sink | `nodes/output/image-out.node.ts` |

## Rules (each one exists because breaking it causes a real bug)

1. **Images are GPU textures**: RGBA8, sRGB-encoded, **premultiplied** alpha, row 0 at the top.
   In a shader, `unpremul()` before color math and `premul()` before returning.
   Sample with `textureSampleLevel(tex, smp | smpNearest, uv, 0.0)` (never `textureSample`).
2. **Masks** are the same storage with coverage in `.r`. Return them with `ctx.gpu.passMask`.
3. **Lengths use `unit: 'px'`** and arrive in `ctx.params` already converted to texels of the node's
   first image input (or the canvas). Never multiply by resolution yourself. Never declare a length
   without `unit: 'px'`. Positions and sizes relative to the frame use `unit: 'norm'` (0..1).
   This is what makes a batch of 480p and 4K files, and the low-res playback proxy, look identical.
4. **Output `unit`**: pass the input image as `size` and it is copied. If you change resolution,
   scale it: `unit: src.unit * (newWidth / src.width)`. A node that defines a new pixel grid
   (Pixelate) sets `unit: 1`, so downstream lengths become art pixels.
5. **Animation must loop by construction.** Drive motion only from `ctx.time.phase` (0..1 over the
   project duration) with whole-number `cycles` params read through `rateClock` (they can also be per second, see "Speeds"): `sin(c.phase * TAU * c.cycles)`,
   `fract(phase * cycles)`, `loopNoise(p, phase, speed)`. Never animate from `ctx.time.seconds`
   or `frame` (only source/time nodes that read footage may use seconds). Read `ctx.time` only when
   actually animating: reading it makes the node re-render every frame. With Loop on the user must never have to "do the math":
   a rate that is not a whole number of cycles, a period that does not divide the loop, a sequence that does not come round
   (palette length, hue step) is closed FOR them. See "Loop snapping" under Pending rules and `lib/loop-snap.ts`.
6. **Do not implement masking or mix.** Set `maskable: true`. Since 0.90 every picture effect (an `image` input and output in the color, filter, stylize, pixel, transform or time group) gets the same "Only affect" section from the kernel without asking: channels, a brightness range of the original, invert, Mix and a Mask socket (`lib/only-affect.ts`, `Engine.applyOnlyAffect`; no extra pass while nothing is limited). Opt out with `limitable: false` where blending with the input is wrong (size changes, other frames, analysis); `only-affect.test.ts` pins the list.
7. **No CPU pixel loops** unless there is no GPU formulation; then set `cpu: true`, use
   `ctx.gpu.read` / `ctx.gpu.upload`, and keep it to analysis on small images where possible.
   Error-prone-but-possible GPU work (compute shaders via `ctx.gpu.device`) is welcome.
8. **Optional inputs can be null**; `required: true` inputs never are (the kernel skips the node).
   Optional textures in `pass()` may be passed as `null`; guard the WGSL that uses them with a
   JS template condition.
9. **No state.** No module-level variables that change, no caches of your own: the kernel caches
   results by params + inputs. Same inputs must give the same output (use `seed` params + hashes,
   never `Math.random()`).
10. **Every number/color/palette/vec2 param is also an input socket** automatically (number, color, palette; a `vec2` takes a
    `vector` wire). Do not add separate inputs for values that are params. Number params named `<stem>X` / `<stem>Y` (/ `<stem>Z`)
    also get ONE bundled `vector` socket for the group: see "Vector sockets" under Pending rules. A wire of another kind into
    such a socket (a picture into a color, a color into a picture) is converted by the rules in "Wiring rulebook".
11. Nodes never import from `src/ui`, `src/io` or `src/cli`.
12. Share code through `src/engine/lib/` or by exporting a helper from the node that owns it
    (e.g. `gaussianBlur` in `blur.node.ts`). Do not copy shaders between files.

    DOCUMENTED EXCEPTION for a live simulation that cannot reach the frame asked for within a work budget: it returns the newest frame it reached and
    calls `ctx.provisional(note)`. The result is never cached (nor anything downstream) and `EvalResult.provisional` makes the player show it,
    not store it, and render again soon. Only in 'preview' quality. See "Catching up in pieces" in docs/MATERIALS.md.

    A renderer that sharpens one picture over several asks may use it too (3D Scene's Raytraced: `lib/raytrace/rt-render.ts` keeps the sum buffer of the
    picture between asks and returns `ctx.provisional('Raytraced · sharpening 12 of 64')` until the wanted pass count), with the same rules: never in
    'final' quality (an export does all the work in one call and must give the same bytes), never cached until final, and the first answer is the cheap
    normal picture. `ctx.note(text)` is the steady companion: a line for the node's face about what this render did ("Raytraced · done", "Raytraced
    pictures are made on a computer. Showing the normal picture."). The engine keeps one note per node path until that node renders again (a render
    that does not call `note` clears it, a cache hit keeps it) and returns them as `EvalResult.notes`; the player shows provisional notes first, else
    these, where it shows "Catching up". An evaluation that had a provisional node never records its result as static (the fast paths would serve
    the unfinished picture for ever).

    `ParamBase.desktopOnly` hides a setting on a phone (layout class `phone` and a coarse pointer): the inspector does not list it and judges the other
    settings' `visibleIf` with it at its default (`ui/lib/phone-params.ts`); the value is kept. `Host.canRaytrace?()` says whether this device may make
    raytraced pictures (the app: false on such a phone) and `Host.refineNow?()` whether a sharpening picture may work now (the app: false while the
    player is playing, so playback keeps its frame rate). Both absent = yes (tests, the command line).

## Testing (required for every node)

`<id>.test.ts` next to the node, using the harness. Tests run on the real GPU: `npx vitest run src/engine/nodes/<category>`.

```ts
import { expect, it } from 'vitest';
import { harness } from '../../testing';

it('vignette darkens corners, not the centre', async () => {
  const t = await harness();
  const out = await t.run('vignette', { amount: 1, radius: 10 }, { image: t.solid(64, 64, [200, 200, 200, 255]) });
  const px = await t.pixels(out.image as never);
  expect(px.at(32, 32)[0]).toBe(200);
  expect(px.at(0, 0)[0]).toBeLessThan(120);
});
```

Each node needs at least: (a) it does what it says on a small synthetic image (assert pixels),
(b) alpha/transparent input survives where relevant, (c) for anything with a length: same result at
2× resolution with `unit` 2 (see `kernel.test.ts`), (d) for anything animated: `t.loopCheck` renders every frame of a loop and compares the step across the wrap (last frame to first) with the ordinary steps: `seam <= LOOP_SEAM_OK` and `motion > 0` (an `exact` option also reports `exactDiff`, 0 = periodic bit for bit), with values that are awkward (a rate of 0.37, a period that does not divide the length, a 5-color palette at speed 2), and add the node to the table in `__tests__/loop-audit.test.ts`. Shader compile errors surface as test failures, so a passing test
also proves the WGSL is valid.

## Time, batch, proxy

- `ctx.time`: `phase`, `frame`, `seconds`, `liveSeconds`, `fps`, `duration`, `loopSeconds`, `loopFrames`, `loop`.
- `liveSeconds` is what a live node passes to `Host.liveFrame`. It differs from `seconds` only below a `pull` that gave its own clock (Repeat,
  Loop Group, Loop Sync): there the live picture is the present. Time-shifted pulls inside it still hold their moment.
- **Two lengths (the split clock).** `project.loopLength` (seconds, optional) is the MASTER LOOP: what everything that repeats follows. `project.duration`
  is only how long the project runs (playback wraps at its end, an export renders it, times the export's `loops`). Absent `loopLength` means
  `duration`, so every file from before the split behaves exactly as it did (same numbers, same cache keys, same pictures). The UI shows a whole
  number of loops as Length and writes `duration = loop * n`; a Media Timeline that sets the project length can leave a non-multiple.
- **`lib/clock.ts` is the one place for clock maths**: `clockOf(project)` (`loopSeconds`, `loopFrames`, `totalFrames`), `phaseAt(frame, clock)`,
  `frameDistance(from, to, clock)` (signed, wraps over the LOOP when Loop is on; `engine.frameOffset` is this). `loopClockOf` in `loop-snap.ts` and
  `ctx.time` are built from it. Do not write `Math.round(duration * fps)` in a node.
- **Rule: animate from `phase`, which is the master loop.** A node that needs a count of frames or seconds per loop (a seeded sequence, a wrap, a
  simulation that starts over at the seam) reads `time.loopFrames` / `time.loopSeconds`, never `time.duration`. Read `duration` only for "how long the
  project runs" (a clip that spans the project, cue times, an estimate of frames to cache, a bake).
- **Loop seam** (param `loopSeam` of Simulate Points, Smoke & Fire 3D, Explosion 3D, Flag, Cape; `blend` for new nodes, `absent: 'restart'` so older projects are unchanged; numbers in `lib/loop-seam.ts`, tests `lib/loop-seam.test.ts`). A simulation cannot run round a loop, so: a flowing Simulate Points fountain is made periodic (`loopSteps` in the spec: births, random numbers, slots and the swirl drift are counted within the loop); its other set-ups dissolve into frame 0 at the output; the gases mix their last frames with packed states kept from the warm-up; the cloths show run frame X + f and ease the last X frames into run frames 0..X-1. Stored caches add the loop length to their signature only when blending. A new simulation node that loops should offer the same setting.
- `ctx.pull(input, { duration, loop })` (Repeat) gives its input another clock: inside it the overridden `duration` IS the loop (the master loop is
  dropped for that scope), so Repeat is unchanged.
- **Repeat / Loop Group timing** (`lib/own-loop.ts`). Hold loop length on (`holdLength`, the default for new nodes): it starts over every `length`
  real seconds, `seconds = mod(t*speed + start, length*speed)`, and upstream is told the project is `length*speed/n` long (`n = max(1, round(speed))`),
  so it plays `n` whole loops of its own and closes at any speed; footage, which reads `seconds`, covers all `length*speed`. When `n > 1` and that pass
  is not a whole number of frames, the time is stretched by under half a frame per pass so the restart shows no jump. Inside, `seconds` advances at
  `speed` per real second and `loopSeconds` is the pass length. Off (`absent: false`: every node saved before the setting): `mod(t*speed + start, length)`
  with duration `length`, so speed also shortens the loop. A saved Loop Group without `loopHold` means off; read its settings with `loopSettingsOf`.
- Cache keys carry `loopLength` next to `duration` only when it is set (`fullKey`, `structSig`), so old keys are unchanged.
- `ctx.pull(input, { seconds })` re-evaluates an input at another time (echo, retime, loop cross-fade).
  While a preview PLAYS, such a pull of something that is not a live source is answered from the pictures that node was already drawn at
  (its history) when it holds exactly that frame for the graph as it is now (`Engine.exactKey`: everything upstream, frame, item); a frame it
  does not hold is drawn once and kept, so playback shows what the export will. `Engine.playbackHistory = 'nearest'` (tests, benchmarks) shows
  the kept picture at or before the frame instead. A live source has no past to draw: its history is read by `ctx.pull(input, { seconds, liveBy })`:
  'pictures' (default) counts the pictures drawn, 'clock' takes the newest one drawn at least that long (project time) ago. A node that looks back
  in time and does not hold moments adds the `liveDelay` setting (`lib/live-delay.ts`) and passes it as `liveBy`.
- **Held live pictures.** A live tracker (`createLiveTracker`) is some pictures behind, so it asks for the live sources wired into it to be shown
  that late: `ctx.holdLive(input, tracker.lag(path))`, on every render (`lib/live-hold.ts` `runHeld`; setting `holdPicture`, on by default). The
  engine keeps the source's results (in the live-history rings) and answers with the one from that many pictures ago, from the next evaluation on,
  in every drawing that runs one of the askers (a thumbnail of the camera alone shows the newest and takes no place in the ring); an ask not
  repeated for 30 evaluations is forgotten. A tracker's picture input is flagged `freshLive`: `ctx.in` is the held picture (draw outputs from
  it), `ctx.newest(input)` the newest (look for things in it), evaluated in a `fresh` scope. A picture is named by the source's `liveTick`
  stamp (`ctx.liveStamps(input)`: newest, shown, and which drawing size): the tracker starts a job for every new picture (several in flight) and
  takes the result found in exactly the shown one, so the offset is zero; the price is that the picture is as late as the finder is (1 to 4
  pictures for a fast one, at most `MAX_HOLD` = 8, the largest of the last 90 lags, so it rarely changes). A finder that cannot keep up (its
  queue grows, or it takes longer than the hold can cover) goes back to one job at a time and the nearest result is used (counted:
  `tracker.stats(key)`). With the setting off: one job at a time, the newest result, the picture never late. Never in 'final' quality, and only
  at the present. Delayed wires (`previous`) are not held: they look at the frame before.
  A live source's own texture is never overwritten while the engine still holds it (`Gpu.sharedByOthers`, `io/live.ts`): otherwise a held
  picture would silently show the newest. To measure on a device, the console has counters in `rsmpsLive` (`lib/live-debug.ts`), and
  `rsmpsLive.copy = true` makes Camera In copy its picture with Mirror off too.
- **Person Mask is steadied** (`lib/mask-steady.ts`, CPU, on the 256 px mask, in picture order): flicker blended, one- or two-result dropouts inside
  the person bridged, small holes filled (settings Steady, Fill holes; 0 = the model as it is). Live playback carries on from the previous
  picture; an export carries on only from the frame before and starts over after a jump, so the same range exports the same.
- Batch: the graph runs once per item. `media-in` picks its asset by `ctx.item.index`. Nodes never
  see lists of images.
  One exception: a `multi` + `lazy` input marked `gathersItems` (Match Cut's Pictures) takes every item of what is wired into it, by
  `ctx.pull(input, { wire, item })` (`ctx.itemsOn(input, wire)` says how many; a process job has the same). Nodes that only feed such
  inputs do not count in `batchCount`, so their files give one run; a node that also feeds something else batches as ever.
- Proxy: during playback the engine may run at reduced resolution. Nodes need do nothing: sources
  decode smaller, `unit` shrinks, lengths follow.

**Camera cuts.** A node whose picture jumps at known frames says so with `cutFrames` (Camera Cut). A node that mixes frames (motion blur,
echo, frame blend, smear) asks `ctx.cutsUpstream(input)`, which walks the wires, and leaves frames of another shot out (`lib/shot-cuts.ts`).

## Audio and MIDI (stream domain)

Audio nodes use the same `defineNode`, the same graph, categories `audio-source`, `audio-fx`,
`synth`, and sockets `audio` / `midi`. Instead of `render` they provide `audio`: a pure DSP kernel
that processes blocks of samples. The whole audio graph runs inside one AudioWorklet in real time
and in a plain loop for export and tests, from the same code. See `src/engine/audio/README.md`.

### Picture to sound (picture taps)

The bridge also runs the other way: a node can look at the picture of every frame and make SOUND from it. Outlines to Audio
(`bridge/outlines-to-sound.node.ts`) traces a picture's edges into one drawing path and plays it as a stereo sound (left = X, right = Y), so an
XY oscilloscope draws the outlines. The pieces:

```
frame domain                                                    stream domain (worklet / offline loop)
picture ─► outlines-to-sound.render ─ Host.publishPath(nodeId, path, seconds) ─► AudioEngine.setPath ─► io.path ─► kernel walks the path
```

* **`NodeDef.pictureTap: true`** marks such a node: a frame-domain `render` whose only outputs are sounds. Nothing in the picture graph ever
  asks for it, so the HOST evaluates it, for every frame it shows and for every frame of an export, as long as the node has a wire in and a wire out
  (`pictureTapIds` in `src/io/picture-tap.ts`). It is evaluated through the normal evaluator (`evaluateHeld` with `node` = the tap), so it still
  reads only what is wired into it: no hidden connection. The player stamps it like a live node (`stampLive`) so it renders again on every call even
  when its picture came from the cache; `Host.publishPath` is therefore called once per evaluation.
* **The drawing** is `OutlinePathData` (`audio/types.ts`; the same shape as `OutlinePath` in `lib/outline-path.ts`, repeated because kernels import no picture code).
  A kernel with `usesPath: true` gets the newest one for its node in `io.path` (same object until a newer one arrives; treat it as immutable). It copies it into preallocated
  buffers at a moment that suits it (Outlines to Audio: the end of a draw, so a new drawing never clicks) and plays silence while there is none or the picture is paused.
* **Live**: `Host.publishPath` -> `PathRouter.publish` (`src/io/picture-tap.ts`) -> `AudioBridge.setPath` -> a `path` message to the worklet
  (`AudioGraphRunner.setPath`). An unchanged drawing (same object) is not sent again; the engine re-sends the last one after it (re)starts.
* **Export**: the sound of a tap depends on every picture of the video, but export muxes sound while the frames are encoded. So before a job renders
  anything, `Exporter.preparePaths` evaluates every picture tap for each frame of one pass of the project (`quality: 'final'`) while `PathRouter` is in export mode (it keeps one
  drawing per frame, nothing goes live), then `renderAudioOffline(..., { paths, fps })` hands each block the drawing of the video frame it falls in
  (`AudioGraphRunner.setPath` between blocks). This serves video export, sound-only export and every codec route alike, and the same graph gives the same file.
  Cost: one extra evaluation of what the tap's picture needs (a 3D object renders twice). A recorded take (`req.take`) exports without it.
* **Known limits**: only top-level nodes are taps (not inside a group); a tap evaluated while the player is busy exporting waits; Host without `publishPath` (tests, the command line) ignores it.

## Plugins

A plugin is a single ES module with no imports whose default export is a node definition (or an
array of them) — the same object `defineNode` takes, with an id like `myname/glitch`. It is loaded
at runtime, validated by `Registry.register`, stored in the browser, and from then on is
indistinguishable from a built-in node. See `docs/PLUGINS.md`.

## Rules added after the first build-out (each from a real bug)

13. **Scaling or repositioning an image inside another: use `sampleCrisp(tex, uv, texelsPerPixel)`** from the
    prelude, never plain linear sampling. Enlarged pixel art must stay sharp (a pixelated layer in Stack came out blurred).
14. **Nothing animates by default.** Spin, evolution, scroll and similar params default to 0; a freshly added node
    is still until the user asks for motion (two cubes "both spinning" was a default spin of 1). Particles are the exception.
15. **Set `softMax` on every number param whose cost grows with its value** (resolutions, counts, radii, iterations).
    The UI stops sliders there and asks before applying a larger typed value. `max` stays the hard limit.
16. **Never do unbounded work in one GPU submit.** Sequential compute passes must be split into bounded submits and
    refuse or fall back above a pixel budget; check output sizes against `device.limits.maxTextureDimension2D` and a
    memory budget and throw a readable `Error` (it is shown on the node). A 9.7 s error-diffusion pass froze the app.
17. **Analysis that should run once uses a `lazy` input** and `ctx.pull(input, { seconds })` at a fixed time
    (palette extraction). Per-frame CPU analysis must be an explicit opt-in param.
18. **A node must produce a sensible result with only its obvious inputs wired.** Make secondary inputs optional with
    a built-in fallback (Dither without a palette wire output nothing).
19. **WGSL reserved words as uniform or texture names fail silently** (e.g. `target`, `size` is reserved by the kernel).
    Use descriptive names and assert pixels in the test.
20. **Wire order of a `multi` input is meaningful** (first = bottom layer); never sort inputs.
21. New socket types beyond the originals: `regions` (tracked boxes), `camera`, `material`, `vector` (three numbers, `[x, y, z]`); param type `device`; node flags
    `playable`, `maskable`. Stream nodes can publish numbers to the picture side with `io.signal` (see audio/README.md).

## Slot outputs (a loop that leaves a node and comes back into it)

A wire that leaves a node and re-enters it is normally a cycle, so it is refused (a delayed output, e.g. Feedback's Last result, is the one
exception: it carries last frame's value). A **slot output** is the second exception, for a node that must hand something to the nodes
around it *within the same frame* and then take their answer back: Media Timeline's editor gives the outgoing / incoming pictures and the
progress of the transition at this frame, a transition made of ordinary nodes mixes them, and the result comes back into the editor.

- `OutputDef.slot: true` marks the node's **early part**; `InputDef.afterSlot: true` marks the inputs the early part may not read. A node
  has both or neither (checked at registration); a slot output cannot be `delayed`.
- At port level there is no loop: slot outputs depend only on the other inputs and on time; the main outputs depend on all inputs. The
  engine therefore evaluates the early part as its own unit: `evalNode(id, scope, lite, 'slot')` (the part is an argument, never on
  `Scope`), its own cache entry and `reads` entry. Its key is the node's normal key built WITHOUT the afterSlot inputs plus a fixed `|slot`
  suffix, so editing what is wired into the afterSlot input never invalidates it. `render` gets `ctx.part === 'slot'`, `ctx.in` is null for
  the afterSlot inputs, `ctx.pull` on one throws, and `ctx.wants` is true only for the slot outputs. The node returns only slot outputs
  then and only the other outputs in the main part (the engine drops the wrong ones).
- `structSig`: a wire leaving a slot output takes the early-part signature of its source, which is what ends the walk. `dependsOnLive`,
  the live-history key and the evaluation memo / stack are part-aware the same way.
- Time is the only context. The early part must be a function of its inputs and the frame: it may not use `lastState`, `keepState` or
  `previous` (they throw in dev), so nothing about it is keyed by node id alone. A time-shifted pull of a slot output (Echo, Delay inside
  the loop) just asks the early part at another frame. The clips the early part pulls are the same cache entries the main part pulls.
- Loop check (`graph.ts`, `connectError`): a cycle is legal only if it leaves a slot output and re-enters the same node through an
  afterSlot input. Any path from a non-slot output back into the node, or a slot output into an ordinary input, stays "That would create a loop".
  The unit rules live in `cycles.ts` (shared by `connectError`, the engine and the file loaders). A slot loop wholly inside a group is legal;
  a loop that would cross the group boundary is refused (a group is one unit from outside). A document that holds an illegal loop anyway
  (a hand-made file) is not evaluated on that loop: the nodes on it report "Cycle in graph", and opening a project or share file removes the wire that closes it.
- **Screen Wall's Touches** (`screen-wall.node.ts`, `lib/wall-touches.ts`) is the second user: fingers need no picture, so `touches` is a slot
  output and Image is `afterSlot`. A picture that follows a finger (Screen Touch, a shape, a Stack) goes back into the same wall in the same
  frame, and asking only for Touches renders nothing upstream of the picture. The value is plain points (on the wall's own shape: the early part
  may not know the picture's size) plus `PointsValue.touch`, the raw reading in wall space, which Screen Touch places on the picture with its
  Picture wire. A Screen Touch that is not wired still reads the `room` an older project stored.
- **`NodeDef.liveSlot`**: live only through its slot outputs. `io/live-stamp.ts` stamps `liveTick` on such a node only while a slot output is
  wired (the param is not declared, so stored documents never hold it); the engine puts the tick into the early part's key and keeps it out of
  the main part's, so the wall's picture stays cached while its fingers are read every frame.
- Speed panel: the early part's time is added to the node's own (`timings` are per node id). Auto layout treats the wire into the afterSlot input as the one that returns.

## GPU memory (rules added by the memory pass)

Measured before the pass: one Pixel Sort on a 4K image held **5.9 GB** of textures for a moment (78 passes of a 67 MB
texture, all alive until the node's render returned), and the app created ~7,000 buffers, ~15,000 views and ~6,600
bind groups in a 3-minute session. Firefox frees the memory behind a dropped wrapper only when it garbage-collects it,
so those peaks and that churn show up there as gigabytes that the memory governor never saw.

22. **Multi-pass loops recycle.** `const prev = rec; rec = gpu.pass(... rec ...); gpu.recycle(prev);` Temporaries that
    a loop produced are handed back with `gpu.recycle(image)` as soon as the next pass has consumed them; otherwise
    every iteration stays alive until `render` returns. `gpu.stats().worstScope` names the node that held the most.
23. **Never create GPU objects yourself.** No `device.createBuffer/createTexture` in `src` outside `gpu/gpu.ts` (a test
    enforces it). Use `gpu.scratch(size, usage, label, { clear })` + `gpu.releaseScratch` for per-render buffers (pooled,
    byte-capped, reusable without any fence because queue operations are ordered), `gpu.scratchTexture` for attachments,
    `gpu.createBuffer/destroyBuffer` for long-lived buffers (vertex/index data: keep a small LRU and destroy on eviction),
    `gpu.view(texture)` instead of `texture.createView()`, `gpu.computePipeline(label, wgsl)` instead of a module-level
    cache. Everything is counted in `gpu.stats()` / `Io.memory()` by category.
24. **Numbers go in uniforms, never in WGSL text.** Every distinct shader string is a pipeline that is never freed.
    `src/engine/__tests__/pipeline-bounds.test.ts` renders every node with moved sliders and fails on a new shader.
    The pipeline cache is an LRU with a cap anyway.
25. **A pass allocates nothing.** Uniforms are written into a pooled buffer, views are cached per texture, bind groups
    are cached by (pipeline, uniform buffer, texture identities) and dropped when a texture dies. After warm-up an
    animated chain creates no buffer, texture, view or pipeline (`src/engine/gpu/memory.test.ts`).
26. **GPU work is throttled**: an evaluation waits (`gpu.throttle`) while more than two frames of work are queued, so an
    export loop cannot queue unbounded work.
27. **RAM tier.** The engine can demote an expensive static result (render time above a threshold that adapts to the
    measured restore cost) to an injected `ColdStore` instead of recomputing it after eviction (`Engine.setColdStore`).
    The store must be lossless. `Engine.coldStats()` reports demoted / promoted and render time saved vs restore time.

### Cache / Bake node

`cache` (category time) passes its input through until the user bakes it (`Io.bake.bake`). Baked, it serves a stored
sequence and its `lazy` input is never evaluated. `ctx.inputSignature('image')` is the structural signature of everything
upstream (no evaluation, independent of proxy and frame); the node compares it with the one stored at bake time and reports
`stale`. The hidden `baked*` params are written by the UI from `BakeResult.params`.
`inputSignature` carries no process state. A node that keeps something it pulled from a process node (Freeze into Points keeps statues caught
from AI Depth / Camera Tracker) also puts `ctx.inputProcessKey(input)` in its memo key: the state plus stored-result identity
(`ProcessStatus.key`) of every non-bypassed process node upstream of the input, '' when there is none. It changes when an analysis finishes.
Baking is a **process** (see "Process mode" under Pending rules): the node's `process.run` is the bake job, `Io.bake` is a thin layer over `Io.processes`, and the `baked*` params are the node's result handle.
`groupOutputWires(graph, nodeIds)` / `groupOutputs(...)` in `graph.ts` list the wires that leave a set of nodes: that is
where cache nodes go to bake a whole group.

### Cache keys, eviction and the player's frame cache

- A node result is keyed by node type + resolved params + the keys of its inputs + unit/canvas size/quality, plus the INTEGER frame when
  the node read the clock (`ctx.time`) and the item when it read the item. Never seconds (float noise), object identity or wall-clock time.
  Keys and structural signatures are built with `stableStringify` (sorted keys): deep-equal params in a different key order give the same key.
  `src/engine/__tests__/caching.test.ts` asserts, per scenario, exactly which nodes render (`renderedNodes` / `RenderTally` in testing.ts).
- Time-keyed entries are limited per node (`TIMED_KEEP`, widened for nodes that are `pull`ed over a span). Entries of `cpu: true` nodes that have
  a non-picture output (detect, track: regions, numbers) additionally leave a weightless "lite" record keyed by structure + frame
  (`liteKeyOf`), so a consumer that only reads such an output (Track looking back over 100+ frames) finds the earlier detections without
  evaluating the node's inputs or repeating a GPU readback. A consumer reading the node's picture or mask output is not served by it.
- Eviction (between evaluations only): lowest value per byte goes first, where value = render time (x 0.25 for time-keyed entries) / (1 + age).
  An expensive static result outlives cheap or per-frame ones; what the previous evaluation used is not a candidate unless the hard budget
  demands it; RAM spill (`demote`) is tried before an expensive entry is dropped.
- The player's RAM frame cache is keyed by `renderHash`: project settings + the viewed node and everything UPSTREAM of it (+ the active
  Output). Editing another branch keeps the finished frames. While playing, up to 4 frames wait to be packed, so even a heavy graph fills the
  cache during its first pass and the second pass is served from it with zero node renders.
- **A picture that builds on its past** (a simulation or a steadying kept between renders, not only the frame and the inputs) must call
  `ctx.buildsOnPast(startedOver)`. The engine then never serves that result again (nor anything downstream), and the player saves its
  frames only as one unbroken run from the first frame at one size, and replays nothing until the run is whole. Without the call, frames
  of different runs end up side by side in the cache and playback flashes (`io/past-run-player.test.ts`).
- **Fill cache** (`Player.setFillCache`, switch next to the green bar, remembered in localStorage `rsmps.fillCache`; pure decisions in `io/fill-cache.ts`). While on, `fillStep` draws the missing frames one at a time, in order from the playhead, straight into the cache at the finest playback size (`ProxyController.ceiling`, not a lowered one) without touching the playhead or the picture on show. Paused: only when the player is idle, nobody is dragging (pointer held or user activity in the last 200 ms) and the GPU queue is empty; any real render (`fillGen`) drops the frame in flight. Playing: only when the next frame is due later than the measured cost of a background frame (+30 %) and the picture on show is current. It stops when all frames are cached, or when one more frame would not fit `cache.maxBytes` (the "Computer memory limit" setting, Settings > Performance; it never asks the cache to evict, so it cannot fill and evict for ever), and does nothing for live sources, Keep going and games. With it on, playback prefers a frame cached at the ceiling over rendering the lowered size, so a full cache plays at full speed.
- `Player.waitForSpareTime(estimateMs, signal)` resolves when background GPU work of that size fits (same rules as Fill cache); `Player.setBackgroundBusy(fn)` lets a background job tell Fill cache to wait while it works.

### The art-grid rule

28. **Art grids.** `ImageValue.cell` (optional, >= 1, may be fractional) says "this image is a crisp (nearest) upscale of an art
    grid; one art pixel covers `cell` texels". Absent or 1 = a normal image. It is set by Pixelate (when it keeps the source size:
    `Keep source size`, or any Mask / Mix < 1) and by the kernel's `applyOnlyAffect`, which crisp-upscales a maskable node's smaller output
    to the input size before blending and stamps `cell = inputHeight / outputHeight`. Per-pixel pixel-art nodes (Dither, Quantize,
    Palette Swap, Mosaic) must work on the grid when `cell > 1`: wrap the effect in `withArtGrid(gpu, image, pixelSizeTexels, (art, grid) => ...)`
    from `lib/art-grid.ts`. It point-samples the input at cell centers down to `round(size / cell)`, runs your function on that
    small image, crisp-upscales the result back to the input size and keeps `cell`. Convert any length you use with `grid.toArt(texels)`.
    Never read `image.cell` yourself, never allocate the grid image yourself, and return an image of exactly the art size. Dither and
    Quantize also take the shared `PIXEL_SIZE_PARAM` (`pixelSize`, 0 = follow the image): > 0 forces a grid of that many unit pixels,
    so full-resolution footage + a tracked mask gives chunky, fast dither in one node. The mask blend still runs at full input
    resolution, so mask edges stay as authored. Nodes that do not preserve the grid (blur, warp...) simply do not copy `cell`.

## 3D Model wire (`model`, "3D Model")

Real 3D travelling through the graph: not a picture and not the math `Solid` (`sdf`) that 3D Boolean cuts with. A `ModelValue` is `{ kind: 'model', parts: ModelPart[] }`; a part is a `ParsedModel` mesh (triangles, normals, uvs, colours, materials, in the model's own space) plus `matrix` (column-major 4x4, model -> scene), and optionally `shading` and `tint` (the source node's Color mode and Color).

- **Immutable.** A value never changes after it is output. A node whose vertices change per frame (3D Character) outputs a NEW mesh object each frame (new `positions` / `normals`; triangles, uvs, colours and materials are shared). Such a mesh carries `liveKey` (the node path) so a renderer keeps ONE GPU buffer for it and rewrites it instead of allocating one per frame.
- **One placement function.** `modelPlacement` in `lib/model-render.ts` decides where a model file stands (Fit to view, Move X/Y/Z, scale, rotate, spin, pivot). `renderModel` draws with it and `modelPart` (`lib/model-value.ts`) puts the same matrix on the wire, so a wired model lines up with the node's own picture (tested).
- **A picture on a part.** `ModelPart.material` (a Material wire value) with a Color map is drawn by the 3D Scene on every material of that part's mesh (`renderModelParts`); the Flag uses it for a wired picture or video (`withPictureColor(null, picture)`). The engine keeps the picture's texture alive with the model value (`texturesOf`) and identifies such a model by its producing node's key, so a video changes the result every frame. Such a picture-only material (`pictureOnly`, made by `withPictureColor(null, picture)`) is drawn with the plain shading and the picture as texture; any other Material on a part is drawn with its own Material shader.
- **Body info on a part.** `ModelPart.body?: ModelBody` (types.ts) is set only by 3D Character, only when its 3D Model output is wanted, for the pose of this frame, in SCENE units (after the part's own `matrix`): `capsules` (`{ a, b, radius }`, one per bone piece: hips, spine, chest, neck, head, arms, hands, legs, feet, the same pieces and radii as the character's Solid), `neck`, `leftShoulder`, `rightShoulder`, `hips` (points), `front` (unit vector the chest faces) and `height` (neck to the soles, the same in every pose). It is built by `characterBody` in `lib/character-solid.ts` with the same mirror (the skinned mesh is mirrored in z) and placement as the drawn mesh (tested against the mesh vertices). "Left" and "right" are the character's own. Cape hangs on it and Cloth drapes over its capsules; a part without `body` (a 3D Object) has none.
- **A copy's own shade.** `ModelPart.vary` (rgb multiply on top of the file's colours, the tint and a Material) lets instanced copies of one mesh differ (Model Array's Color variety); the 3D Scene applies it normal and raytraced.
- **Moving whole parts.** Group 3D and Model Array move parts with `lib/place-parts.ts` (`movePart`): meshes and lamps by their matrix, a liquid by its box's middle (it only keeps a move), a gas or fog not at all, a character's `body` along with it.
- **Who outputs it** (an `optionalOutputs` entry, built only when `ctx.wants('model')`): Image to 3D (`lib/image-mesh.ts`: the picture's alpha on a grid of at most 256 cells, read back once and cached; Extrude = front and back faces with the live picture as texture plus cell-edge walls (blocky) or marching-squares walls (smooth), Lathe = the row radii spun around the vertical axis; with Depth jumps Cut, a Depth map and Relief, the mesh is built of relief sheets cut at the jumps (`lib/depth-cut.ts` snaps the depth, read back with the coverage); Bevel, Displace map, Deform, and Relief with Depth jumps Join are not part of it), Flag (cloth and pole, see docs/CLOTH.md), Cape (the wired character's parts plus the cape) and Cloth (the wired models plus the sheet, see docs/CLOTH.md), 3D Object (Custom model: the loaded file; the primitives: a triangle mesh from `lib/primitive-mesh.ts` at the size the node draws, Edge bevel and Deform not included), 3D Character (the posed, skinned mesh of this frame with its face shapes), 3D Modeler (its mesh with Smooth applied). Array 3D takes it in to draw instances.
- **3D Scene** (`scene-3d`) takes any number of models (`models`, multi), an optional Camera, an optional Sky and "Size from", and the light. `renderModelPartsFull` (`renderModelParts` is its picture-only wrapper) draws every part with the pipelines of `renderModel` into one shared multisampled depth buffer, so parts hide each other correctly in any wiring order. Without a Camera the built-in camera frames the joint bounding sphere of all parts. GPU rules: meshes are uploaded once per mesh object into the same LRU as `renderModel` (all parts of one scene are pinned while its uploads run); `liveKey` meshes use one reused buffer per key; uniforms are pooled scratch buffers and the MSAA / depth textures are pooled scratch textures. A part with a `material` (3D Object and 3D Modeler put the Material wired into them on their part) is drawn with that Material's shader, the same pipelines `renderModel` uses. The `depth` output (optional) is a second, non-multisampled pass in the Depth encoding below (distance from the camera position, perpendicular distance for an orthographic camera), so Defocus works on it. Raytraced (step 2, G): Toon and Matcap parts are matte stand-ins in the traced scene (`rtRole` in `lib/raytrace/rt-scene.ts`, hidden from the camera) and Hologram and Wire parts are not traced; those four are drawn by `renderModelPartsFull` itself over the traced picture (raster on top, where nearer than the traced Depth within 1 %), and fog (and any smoke or fire box beyond the 4 biggest, `rtTracedGases`) is marched over it by the same `layerVolumes` the normal picture uses (the 4 biggest boxes are traced: `frameOf` feeds them to the kernel as `RtFrame.volumes`, rewritten on every ask like `lights`, and their numbers are in the request key and seed); a fire's lights are made as raster makes them and passed to the tracer for that ask only; only Liquid and Cel shading still send the picture back to the normal draw. Limits: no wireframe / Deform per part, part scale must be uniform. Users and contributors: [RAYTRACING.md](RAYTRACING.md) (what is traced, known limits, the layer 2 hook: only `rtNearest` and `rtShadow` touch the BVH).
- **A lamp on a part.** `ModelPart.light` (the Light node, `light-3d`) is a point, spot, area or sun light in the part's own space (`pos`, `dir`, linear `color` already times brightness, `reach`, `coneCos`, `size`, `width` / `height` / `right` / `up`, `shadows`), on a part with an empty mesh, so any node that transforms parts moves lamps too and every other node ignores it (it never changes framing). `lib/lights.ts` collects them (`lampsOf`: matrix applied, brightest times reach first) into the same storage buffer as the fire lights: header (count, fire shadow, cube side, lamp count), then 5 vec4 per light, fires first (at most 8), 24 in all. Normal picture: inverse square with a soft floor and a smooth cut at the reach, added in linear light; an area light is a representative point and lights its front only; up to 4 lamps with Shadows on get a depth cube each (soft by `size`, sharp at the contact), beyond that no shadow; clear glass does not block them. Raytraced: a point on the lamp is sampled (real soft shadows), one light per bounce picked by how much it can matter there; lamps also light traced smoke. A sun (kind 4) is parallel light along `dir`, without falloff or reach; in the normal picture its shadow is one orthographic layer of the same depth array, fitted to the solid parts (it counts as one of the 4). "Show lamp" sends a second part, the glowing body (`ModelPart.lampBody`): it never frames, shadows or lights anything. The 3D Scene's "Light in the air" (`lib/lamp-air.ts`) adds each lamp's glow along the view ray up to the depth. The Relight node reads the same list with the same WGSL (`LAMP_WGSL`, `LAMP_EXTRA_WGSL`), so a lamp lights both equally strongly. Limits: the normal picture does not light smoke, fog or liquid with lamps. 3D Scene "Sunlight" (`sun`, default 1) turns the sun down for night scenes. One-step: "Add a light" on a 3D Scene (`lib/light-setup.ts`).
- **Lamps on smoke.** The gas march (`lib/gas/render.ts`) does not loop over lamps per pixel: a compute pass first fills a small grid over the gas box with the lamp light each cell sends to the eye (falloff, smoke in the way, models' shadow layers, `smokePhase`), and the march reads it once per step. `smokePhase` (`lib/smoke-light.ts`) is the one rule for light through smoke in both renderers and never goes under 1, so front-lit smoke keeps its look.
- **Materials and lamps.** A rasterised Material's `matShade` leaves `gLamp`: the color lamps light (color map included, less for metal, none for glass, emissive, matcap, hologram and wire) and its share of the shine.
- **Sky wire (`sky`, `SkyValue`)**: a 360 degree picture of light. The Sky node (nodes/generate/sky.node.ts) reads one of the built-in skies (`public/skies/*.hdr`, CC0 Poly Haven, fetched like `models/` relative to the page so they ship in the web, desktop and phone builds; the Studio is made in code) or the wired picture (treated as sRGB LDR), and `lib/sky.ts` builds, ONCE per picture and cached by `key`, the CPU data (a mip chain of linear float levels, 9 spherical-harmonics colours of the light, a 512 px preview) and, once per device, an `rgba16float` texture with the whole mip chain (never pooled or destroyed: a sky value may sit in the engine cache). `strength` (Brightness) and `turn` are plain numbers on the value, so moving them rebuilds nothing; the cache signature of a sky is its key + those two numbers. The 3D Scene lights its models from it: soft light from the harmonics, a reflection sampled from the mip chain (sharper for a small "Highlight focus" gloss, blurrier for a large one), the node's own light kept as an extra sun, a filmic tone map plus the sRGB curve (the app otherwise shades in display colours, so a sky-lit part converts its base colour to linear first). A part with a Material gets the sky as its environment (`matEnvAt` is swapped for a sky lookup that follows the material's roughness) and an ambient taken from the sky's brightness; its own shading is otherwise unchanged. "Sky behind" draws the sky through the camera under the picture. Only a wired Sky lights a scene: there is no default sky. Axes: u = atan2(x, z) / 2pi + 0.5, v = 0.5 - asin(y) / pi.
- **One-step setup**: "Put in a 3D Scene" (`lib/scene-setup.ts`, `Editor.putInScene`, one undo step) adds a 3D Scene or uses the one already on the level, wires the model in and moves the node's picture wire to the scene. "Add a cape" on a 3D Character (`lib/cape-setup.ts`, `Editor.addCape`, one undo step) adds a Cape, wires the character's 3D Model into it and, when that model already fed a 3D Scene, sends it through the Cape instead. Everything is a real wire: a scene only draws what is wired into it.

## Path wire (`path`, "Path")

A curve in space, the base of the "Curves & Paths" family (category `curve`, color `#7b6cff`). Draw Path makes one; Roto Shape can take one instead of its own points. It connects only to `path` sockets. The value is `PathValue` (types.ts):

```ts
{ kind: 'path'; pts: Vec3[]; closed: boolean; length: number; frame?: [number, number][]; key?: string }
```

- `pts`: dense samples (256 by default), **evenly spaced by arc length**, in scene units. A closed path does not repeat its first sample at the end. So "t 0..1 by distance" is a plain index lookup (`pathPointAt`), and a follower moves at constant speed.
- `length`: total length in scene units (a closed path includes the way back to the start).
- `frame`: the same samples in picture coordinates 0..1 (x right, y down). Present only when the path was drawn on the picture.
- **Picture to scene convention**: a path drawn on the picture lies on the ground, 4 units across: `x = (u - 0.5) * 4`, `y = 0`, `z = (v - 0.5) * 4` (`frameToScene` / `sceneToFrame` in `lib/path.ts`). The picture's aspect ratio is not applied.
- `lib/path.ts` is the pure helper library (`buildPath`, `pathFromFrame`, `resampleEven`, `pathPointAt`, `pathTangentAt`, `pathFrameAt`, `splineAt` = the Catmull-Rom the Motion Path node uses). `corners: 'sharp' | 'smooth'` picks straight sides or a Catmull-Rom spline; closed paths wrap.
- The on-picture editor (`PointsOverlay`) works on any node with a `points` json param plus a `closed` bool or a `corners` enum: tap to place points one by one (the first three append in order), tap point 1 to close the loop, drag to move, Delete / "Remove point" to take one away. A node with `corners` but no `closed` param is always a closed shape (Roto Shape).
- GPU drawing of a polyline (distance and inside test) is shared in `lib/path-gpu.ts`.
- **Riding a path.** `lib/path-follow.ts` is the one place for "where along the path at this moment": `pathProgress(phase, { closed, laps, start, mode })` (closed: `fract(start + laps * phase)`; open: an eased there-and-back, or `once`), `pathDirection` (-1 on the way back, so a follower turns round) and `poseOnPath` (position, plus yaw / pitch from the tangent and an optional lean into turns, as the 3D nodes' `rotX/rotY/rotZ` via `objectRotation`). Nodes: 3D Path (`path-3d`: ready-made shapes from `lib/path-shapes.ts`, or lifts a drawn path; its picture is the curve seen from a wired Camera or a framing 3/4 view, `lib/path-preview.ts`), Follow Path (`follow-path`: Path in, Motion out for a 3D Object's Motion input, optional Position and Progress outputs) and Path Camera (`path-camera`: Path in, Camera out, looks ahead or at a point). Time comes only from `ctx.time.phase`; they are listed in `OUT_OF_SCOPE` of the loop audit because their outputs are not pictures. One-step setup: "Move along a path" on a 3D Object (`lib/path-setup.ts`, `Editor.moveAlongPath`, one undo step) adds a 3D Path (circle) and a Follow Path wired into the object's Motion input. A 3D Character has no Motion input (it lacks `rotX` / `rotZ`), so it is not offered there yet.

- **Building from a path** (part 3). Tube Along Path (`tube-path`): `lib/path-tube.ts` sweeps a round, flat ribbon or square profile along the path with parallel-transport frames (a closed path is joined seamlessly by spreading the leftover twist over the loop); `grow` (0..1, wireable) builds only the first part, so a wired Animate draws it on. The mesh is a `ParsedModel` cached by path key + settings (`tubeMesh`), drawn with `renderModelParts` like Flag, and leaves as a 3D Model (`optionalOutputs`). Copies Along Path (`copies-path`): `lib/path-copies.ts` gives one 4x4 per copy (front = +z turned along the tangent, uniform scale, size ramp); every copy is the SAME mesh objects of the wired model as extra parts with their own matrix (`fitModel` centres and sizes the model first), so each mesh uploads once; Array 3D is not touched. Both use one fixed built-in camera (`framedCamera`, `lib/path-model-draw.ts`: a 3/4 view of the whole PATH, so the picture does not zoom while the tube grows or the copies slide) unless a Camera is wired. Text on Path (`text-path`): `lib/path-text.ts` rasterises the text one letter at a time through `Host.rasterizeText` and lays the letters into one strip; the shader finds, per pixel, the nearest bit of the path (distance along it, signed distance to its side) and reads the strip there, so letters bend with the curve and stay upright to it (an open path carries the text straight on past its ends). It uses `PathValue.frame`, or maps x/z back with `sceneToFrame`. Sliding (`offset`, `laps` x phase) wraps on a loop and goes there and back on a line. One-step: "Make a mask" / "Put text on it" / "Make a tube" on a Draw Path (`addFromPath` in `lib/path-setup.ts`, `Editor.addFromPath`, one undo step; the tube goes through a 3D Path of Size 4 that lifts the drawn path as drawn). Template: Neon tube drawing on.

## Editing nodes (Media Timeline)

29. **Evaluate only what is shown.** A node that picks among several picture sources (an editor, a switcher) declares the input
    `multi` AND `lazy` and fetches each source it needs with `ctx.pull('clips', { seconds, wire })`. `wire` is the position of the
    wire among that input's wires (wire order, as for layer inputs). Sources it does not pull are never evaluated: there is a test that
    counts renders (`nodes/time/media-timeline.test.ts`). The input is `lazy`, so the node itself reads the clock and renders per frame.
30. **A node can set the project length** with `projectLength?(params) => seconds | null` on its definition. Only
    `effectiveDuration(graph, registry)` / `withEffectiveDuration` in `graph.ts` reads it: the editor store applies it to
    `project.duration` on every commit and load (so player, exporter and UI all see one number), and the CLI applies it before its
    `--duration` override. Do not compute the length anywhere else. The result is a whole number of frames, at least one frame.
31. **Per-wire audio**: a kernel with `perWire: true` also gets `io.inWires[name]`, one block per wire in wire order (`io.in` is still
    the sum). Use it to gate, fade or route wires individually; do not use it to mix (the host already sums).
32. **Edits are pure data with pure helpers** (`lib/media-edit.ts`): which clips are active, local time, fades, moves, trims and splits
    are plain functions shared by the node, its audio kernel, the editor UI and the tests. `lib/media-edit-graph.ts` keeps the clip
    sources in step with the wires (new wire = new clip at the end; removed or reordered wire = clips follow their source); the editor
    store calls it on every commit. A node that has both `render` and `audio` must also be listed in the glob of `audio/nodes.ts`
    (the audio worklet only imports what is listed there).

## Wiring rulebook

Which wire kinds may be joined, and what happens to the value on the way, lives in ONE table: `CONVERSIONS` in `src/engine/conversions.ts`.
Each row is a pair (`from`, `to`) with one or more ways (`id`, chip words, one-sentence `describe`, optional `insertNode`); `ways[0]` is the default.
A wire may carry `Edge.convert` (a way id, `/^[a-z0-9-]{1,40}$/`) to pick another way; absent means the default. `setWireConversion` in `graph.ts` sets it.

- `src/engine/bridges.ts` (`bridgeFor(registry, from, to)`) names the node that turns one kind into another (a curated table, else a search for a simple node). The wire drag and tap-to-wire use it to offer "Add <node> between" when a wire does not fit; it never changes what `canConnect` allows.
- `canConnect(from, to)` is `from === to || conversionFor(from, to) !== null`. Nothing else decides what can be joined.
- The evaluator converts every wire whose two ends differ (inputs, params and `ctx.pull`) through `conversionWay(...)` and `runConversion(wayId, value, env)` in `src/engine/convert-run.ts`.
  Results that hold no texture are kept per (upstream result key + port, way id), so a still picture is converted once. The one special case kept in the engine: a `perPixel` color param
  fed by a way for which `readsPerPixel` is true takes the picture itself (`ctx.colorMaps`) instead of a converted value.
- To add a new pair or way: add the row in `conversions.ts` (Points rows in `lib/points-rules.ts`) and a runner under the same way id (`convert-run.ts`, Points runners in `lib/points-convert.ts`). No engine change.
  Never rename a shipped way id: it is saved in projects. `conversions.test.ts` checks the table.
- **Painted surface masks** (`mask -> surface` way `painted-surface`, `image -> surface` way `picture-surface`): the picture becomes a surface mask with one `picture` term (white = on, mid grey = half, black = off), laid on by the model's UVs, or from the front when it has none.
- **Picture → mask** (`image -> mask`, runners in `convert-run.ts`, pixels from `lib/image-to-mask.ts`, shared with the Image to Mask node). A channel is a mask: any picture wire may go into any Mask input (also the Mask socket the kernel adds for Only affect).

  | wire | way id | chip | what it does |
  | --- | --- | --- | --- |
  | picture → mask | `picture-brightness` (default) | luma → mask | bright parts become the mask; inserts Image to Mask |
  | picture → mask | `picture-auto` (written on wires made in the editor) | auto → mask | any texel below 250/255 alpha: the alpha is the mask, otherwise the brightness. The lowest alpha is found on the GPU (4x4 minimum passes down to 1x1, every texel, no readback) |
  | picture → mask | `picture-alpha` | alpha → mask | opaque parts become the mask, see-through parts are left out |
  | picture → mask | `picture-red` / `picture-green` / `picture-blue` | red → mask / green → mask / blue → mask | that colour channel (un-premultiplied) |

  `Editor` saves `convert: 'picture-auto'` on a picture → mask wire the person makes (drag, tap, Add node from a wire, drop on a node). An absent `convert` is still brightness, so projects made before are unchanged; engine `connect()`, setups, templates and MCP write none.
  It replaced the old curated bridge `image>mask` and the converter-node drop in `ui/lib/wireConvert.ts`: a dropped wire is now one real wire with the chip on it.
- **Points rows** (`lib/points-rules.ts`, runners in `lib/points-convert.ts`; rebuild code in `lib/points-rebuild.ts`). Points remember what they came from in `PointsValue.from`
  (`picture`, `mask`, `terrain`, `model`, `path`, `palette`, `regions`, `body`, `face`, `animal`), so a wire back turns them into the same kind of thing with the MOVED points:

  | wire | way id | chip | what it does |
  | --- | --- | --- | --- |
  | picture → points | `image-to-points` | picture → points | one point per `step` pixels, upright, the picture's colours |
  | mask → points | `mask-to-points` | mask → points | the same, grey `Cd` plus a `mask` value; black makes no point |
  | landscape → points | `terrain-to-points` | landscape → points | a grid up to 200 x 200 with the faces kept; `from` also keeps the land's size and place |
  | model → points / path → points | `model-to-points` / `path-to-points` | model → points / path → points | corners with faces / samples in order |
  | points → picture | `points-to-picture` | points → picture | `from.kind === 'picture'`: each point paints its `step` x `step` cell at its moved spot (exact at step 1). Others: round dots seen from the front (Draw Points defaults). Inserts Draw Points |
  | points → mask | `points-to-mask` | points → mask | `from.kind === 'mask'` rebuilds it. Others: dots, brightness becomes the mask |
  | points → landscape | `points-to-landscape` | points → landscape | `from.kind === 'terrain'`: heights come back from the moved points (exact at the same detail). Others: highest point per grid cell, holes filled smoothly |
  | points → model / points → path | `points-to-model` / `points-to-path` | points → model / join in order | see From Points |
  | colours → points / points → colours | `palette-to-points` / `points-to-palette` | colours → points / points → colours | one point per colour in a row (x -2..2, y 0), `Cd` = the colour (4th number = opacity). Back: the colours in point order, exact from a palette (extra stop numbers kept); other points give their `Cd` (white if none), at most 256 spread evenly |
  | boxes → points / points → boxes | `regions-to-points` / `points-to-regions` | boxes → points / points → boxes | one point per box centre (frame as a 4 x 4 square, y up) with values `w`, `h`, `id`, `score`; labels and landmarks stay in `from`. Back: moved and resized by `w` / `h`, landmarks move with the box; other points become small boxes (`w`/`h`, else `size`, else 4%) |
  | body → points / points → body | `body-to-points` / `points-to-body` | body → points / points → body | one point per joint at its 3D `world` place (metres), values `id` (joint), `item` (person), `visibility`, `image` (2). Back: moved joints; other points: every 33 make one person |
  | face → points / points → face | `face-to-points` / `points-to-face` | face → points / points → face | one point per landmark (478) at its picture place (`id`, `item`). Back: moved landmarks, box follows the average move, expressions and head kept; other points: every 478 make one face |
  | animal → points / points → animal | `animal-to-points` / `points-to-animal` | animal → points / points → animal | one point per landmark (17) at its picture place with the picture's shape (y = (0.5 - v) * 4 / aspect), values `id`, `item`, `score`. Back: as face; other points: every 17 make one animal |
  | shape → points / points → blobs | `sdf-to-points` / `points-to-sdf` | shape → points / points → blobs | shape field → about 5,000 points evenly on its surface (`N` = the way the distance grows, `Cd` = the colour of the nearest shape, `size` = 0.8 x the gap), made on the CPU with the same distance functions the renderer has (`lib/sdf-eval.ts`, `lib/points-shape.ts` `pointsFromSdf`; To Points "A solid shape" adds Fill the inside and the count). Points → a `cloud` shape (see "SDF scenes") from Metaballs, up to 20,000 points (more are thinned evenly), radius = size x 1.2 x Size, melt = Smoothness; default Size 1, Smoothness 0.6, 64 cells. Both cached by the value |

  Volume from Points (`lib/points-fog.ts`) has no wire row: it is a node, points → a `gas` volume part of a 3D Model (a density field of soft puffs, 72 cells on the longest side with an 8-cell empty border, put in the same tile picture a gas uses; one colour = the density-weighted average Cd, up to 50,000 points). It can be put in a 3D Scene (`putInScene`) like Fog.

  Sound and notes to points, and back (bridge nodes in `nodes/bridge/`, built like Envelope Follower and Outlines to Audio, see `src/engine/audio/README.md`):
  - **Audio to Points** (`sound-to-points`, category points): audio in, points out. The kernel keeps the last half second like the Oscilloscope and publishes `w0..` (strongest sample per slice, Steady starts at an upward zero crossing), `l0..`/`r0..` (left/right samples) or `s0..` (pitch bands from the Oscilloscope's FFT, `bandLevel`) with `io.signal`, only the ones the Shape needs; `render` reads them with `Host.signal` and builds one point per slice (`soundToPoints`, pure): Wave line, Circle, Left/right drawing (x = left, y = right, times Size), Spectrum. Values `level`, `band` (0..1 along), `size`, `id`. Up to 128 points. Export: the same numbers per video frame from `analyzeSignalsOffline`; a live microphone is silent offline.
  - **MIDI to Points** (`notes-to-points`): MIDI in, one point per held note, in press order (up to 32): x = pitch between Lowest and Highest note, y = velocity, values `pitch`, `velocity`, `held` (seconds), `size`, `id` (the note). Notes are read like MIDI to Numbers.
  - **Points to Audio** (`points-to-sound`, a picture tap): points in, audio out. `render` turns the points into an `OutlinePathData` (`pointsToPath`: x, y in point order, z ignored; Fill the scope scales to -1..1, or Scene reach keeps scene units; a step over 4 times the usual one is a jump; at most 4096) and calls `Host.publishPath`; the sound side IS the Outlines to Audio kernel. Audio to Points (Left/right drawing, Size 2) after Points to Audio (Scene reach 2) gives the points back. The three files are bundled into the AudioWorklet, so they import no GPU code (preview picture: `bridge/points-preview.ts`).

  Snap to Surface, Surface from Points and Point Trails (points nodes, no wire row of their own):
  - **Snap to Surface** (`lib/points-stick.ts`, `lib/triangle-bvh.ts`): the wired 3D Model is read as scene-space triangles (`pointsFromModel`) and put in a bounding-box tree once per model value (`surfaceOfModel`, a WeakMap). Each point goes to the closest spot, or along a ray straight down / along its `N`; `N` (and optionally `Cd`, `uv`) are taken from the corners' values at the hit. Points with no hit stay exactly where they are. About 0.8 s for 100,000 points on 20,000 triangles.
  - **Surface from Points** (`lib/points-surface.ts`, `lib/hull3d.ts`): Quickhull written here (no library). Flat sheet = Delaunay triangles from the lower hull of the points lifted to (u, v, u² + v²), seen along the flattest axis (front = x/y, above = x/z, side = y/z; the third coordinate is carried along). Wrap around = the convex hull. Corner `i` of the model is point `i` (more than 100,000 points are thinned evenly first). Its Points output is the input with `tris` set and `from` dropped; `pointsToModelNote` turns points that have `tris` and no `from` into one surface mesh (as it does for a landscape).
  - **Point Trails** (`lib/points-trails.ts`): asks the wired points for the frames just before now with `ctx.pull('points', { seconds })` (oldest first, so a Simulate Points upstream runs forward; with Loop on the times wrap round the loop, otherwise nothing before frame 0 is asked for; a still input is not pulled at all). Points are followed by `id` (else by number); a trail ends where the point is missing, has `size` 0, or its `age` runs backwards (born again). Output: the head points first (same numbers and values) then the trail points, with `age` 0..1, `v` (units per second) and a shared `id`. At most 120 frames and 1,500,000 points (a longer tail on more points is cut shorter); the lines (reusing `linesMesh` with per-end radii) thin whole trails beyond 120,000 segments.

  The data ways live in `lib/points-data.ts` (pure CPU). Their `from` keeps the whole original value; the way back writes the moved points into a copy of it and keeps any number the points did not change (compared as float32), so an unmoved round trip is `toEqual` the original. A `from` whose point count no longer matches (points deleted) is ignored and the "other points" rule applies. Audio and MIDI are in `NO_POINTS_FORM` with the reason "live stream; use Audio to Points / Points to Audio / MIDI to Points" (the wire carries a handle to the live sound stream, not numbers, so no wire converter can read it; the three bridge nodes below cross over instead); letters are in `NO_POINTS_FORM` (the wire is a recipe of effects, not letters).

  Wire kinds with no points form are listed with a reason in `NO_POINTS_FORM` (and `POINTS_FORM_PENDING` for those being added); `lib/points-rules.test.ts` fails when a new wire kind is in neither the table nor a list.
  `ConvertEnv.canvas` is the picture size of the receiving node (used by points → picture / mask). The viewer asks for a picture with `EvalRequest.asPicture`: through `EvalGate.evaluateHeld`, a result that is only points
  is drawn like Draw Points with its defaults (`Engine.pointsPicture`). A preview only, nothing is wired.

### Wire families

Wire colours are not per kind: every `SocketType` belongs to one of a few families (picture, value, motion and time, sound, 3D, points, found things; recipe and project for later) and takes its colour.
A small mark inside the socket dot (plain dot, ring, target, square, diamond, triangle, half, bar) says the exact kind. The table is `src/engine/families.ts` (`FAMILY_OF`, `KIND_INFO`, `nodeFamily`);
it is typed over `SocketType`, so a new kind does not compile until it has a family and a free mark. The colours are the `--fam-*` tokens in `src/ui/tokens.css` (`--sock-*` point at them).
Terrain keeps its black wire and strip as the single exception. A node's strip colour is the family of its first output; nodes about the project itself (`PROJECT_NODE_TYPES`, Output nodes) get the Project strip.

## Pending rules (to be numbered)

- **Game state = `keepsState` + `ctx.lastState()`.** For the Game page's unlooped run (`Player.setRunOn(true)`): a node with `keepsState: true` may return a reserved
  `state` (any plain JSON-like value, not in `outputs`, never wired) and read the last one with `ctx.lastState()` (`{ state, frame }`, or null). The kernel keeps it per node
  INSTANCE id in `Engine.nodeStates`, never in the evictable cache. The node computes `dt = (frame - last.frame) / fps` itself, so skipped frames integrate correctly (cap dt in the node).
  Asking again for the same frame (a preview re-render) returns the state from BEFORE that frame, so nothing is stepped twice. Time going back (scrub, restart) returns null: start from
  the initial values. `Engine.resetState()` forgets all of it (Stop). Reading it makes the node time-dependent. The state is not part of the cache key, so the rule is: same inputs in the
  same frame order give the same result. No module-level state in the node file (see Drive in `nodes/input/drive.node.ts`; test in `__tests__/keeps-state.test.ts`).
  `keepsStateIf(project)` narrows `keepsState` to where the project needs it (Track only in Live work mode); everywhere else the node is a normal cached node (`statefulNow(def, project)` asks). **Ring:** a stateful
- **Saved state for live nodes (`persistState`).** A `keepsState` node may also set `persistState(state) -> params patch` (pure; e.g. `{ tokens: [...] }`). When a project is saved or autosaved the editor (`Editor.persistLiveState`, called every 4 s, when the page is hidden, before "Save file" and when leaving a tab) asks each such node that is stateful NOW (`statefulNow`) for the patch made from `Engine.lastStateOf(id)` and writes the differing keys into its params WITHOUT an undo entry (nothing happens when they already match; pure part in `lib/persist-state.ts`). The node starts from its params, so a reopened project continues where the live session ended. When the user changes the params (undo, inspector, overlay) the state must restart from them: keep a signature of the params the state started from INSIDE the state, and accept the state only while the current params match that signature or the patch `persistState` made from it (otherwise the node would restart from its own saved patch and drop a tween in progress). Plugin UI reads the live state with `api.editor().stateOf(nodeId)` (a copy; not announced by `subscribe`, poll it). Test: `__tests__/persist-state.test.ts`.

  node also keeps its last 64 stepped results (`Engine.stateRing`, per instance, plain-data outputs only: a node that returns pictures is not ringed). A time-shifted pull (not the frame being evaluated) for a frame EARLIER than the
  latest stepped one (Region Trails asking Track for frame - k) is answered from the ring (nearest kept frame at or before it, else the oldest) without rendering and without touching the state; the evaluated frame always renders.
  The ring is cleared with the state (`resetState`, a start-over, `forgetAll`). **`keepsStateAcrossLoop`:** with Loop on, a jump from the last frame(s) back to frame 0 is a wrap, not a scrub: `lastState()` keeps returning the state,
  so the node must not depend on frame numbers only going up (Track counts its own steps). A real scrub back still starts fresh.
- **Lean play (`Player.setLean`, set by the Game page's Play / Stop).** While a game plays the frame goes straight to the screen: no RAM frame cache (no readback, no packing, nothing restored), no auto-quality governor (`ProxyController` is not fed and the picture never drops to a coarser level), and no `onSubmittedWorkDone` wait after every frame (the engine's own `gpu.throttle` still keeps at most two frames queued). The preview level is `playbackProxyCap(viewerTarget)`: as fine as the screen shows (rounded UP to a level, device pixel ratio up to 2), never coarser, 1 when the screen is at least as big as the picture. The viewer fills the window while playing (no 32 px frame, no whole-pixel snap, smooth scaling); the project option "Fill the screen while playing" (`ProjectSettings.fillScreen`, game pages) crops to cover instead of bars. Stop restores everything. Numbers, vectors and motion are already keyed by VALUE downstream (`valueSig`), so a Controller that is re-rendered every frame (live tick) does not re-key anything below it when its values did not change.
- **`NodeDef.keyParams`**: the cache key uses what the result really depends on instead of the raw params. Score Text keys by its finished words, so a number that changes without changing the words (a timer in whole seconds) is a hit and the text is neither rasterised nor uploaded again. Pure and cheap. Measure per game with `src/engine/__tests__/game-bench.test.ts` (`GAME_BENCH=1`, writes `/tmp/game-bench.txt`: nodes re-rendered, uploads, readbacks, GPU object creation per frame); `src/io/game-play.test.ts` plays through the real Player.
- **Feedback nodes (`feedback: true`, Previous Value).** A loop of wires is a cycle and refused, but games need loops (the horde hurts the player who moves the horde; the finish line stops the car).
  A node with `feedback: true` (needs `keepsState`) is the one place a loop may pass: `graphIndex` keeps the wires INTO it out of `inbound` (so ordering, signatures and the "Cycle in graph"
  check never see them), and `connectError` ignores them when looking for a loop. Its `render` sees no inputs and outputs `ctx.lastState()`. After the root evaluation the engine
  (`captureFeedback`) pulls the node's input at this frame and stores it with `keepState`, so the next frame reads it; the same frame again replaces it (nothing advances twice), going back
  or `resetState()` gives null (the node's start value), skipped frames use the latest value. `retypeBy` (an enum param naming a socket type) lets one node carry number, vector or motion.
  Loops that do not pass through a feedback node are still refused. Test: `__tests__/last-frame.test.ts`.
- **`blocks` socket (Burrow, the dig-and-build template).** Voxel World (`keepsState`) makes a `BlocksValue` (grid of block ids, row 0 at the bottom, plus `key`); only the player's edits are kept as state on top of the seed's generated world (`lib/block-world.ts`). Platformer (`lib/platformer.ts`) collides with it; Draw Blocks draws it and the character. The engine's `valueSig` uses the value's `key`, never the cells. The loop (Platformer needs blocks, Voxel World needs the aim) is closed with a Previous Value set to Position. The Controller has a third button C (Z key, gamepad X, on-screen C).

- **`crowd` socket (Swarm Night, the top-down survive-the-horde template).** A `CrowdValue` is parallel lists (`x`, `y`, `v`, `k`, `id`, `n`, plus a cheap `key` the engine uses as its signature, like `blocks`): Horde's enemies (`v` = health share 0..1), Auto Attack's `hits` (`v` = damage, `id` = enemy id) and `shots` (what to draw), Gem Drops' gems. All the steps are pure functions in `lib/horde.ts` (Walker, Horde, Auto Attack, Health, Gem Drops); the nodes are thin `keepsState` wrappers. The loops (the weapon hurts the horde it reads, Health's Dead stops the hero that moves the horde) are closed by Previous Value, which has a `Crowd` kind for this. Draw Arena sorts enemies and gems into a coarse grid on the CPU and uploads one small float texture, so a pixel only looks at nine cells. Walker's Position carries the arena size as its third number so the edge is drawn without a second wire. Test: `__tests__/horde-game.test.ts`.

- **Pictures and colors are interchangeable.** The wiring rulebook (`CONVERSIONS`, see "Wiring rulebook") lists `image -> color`, `image -> mask`, `mask -> color`, `mask -> image` and `color -> image`; the runners are in `convert-run.ts`. **The rule (owner): a picture wired into a color is pixel by pixel unless there is an Average Color node in between.** (1) A color PARAM declared `perPixel`
  reads a wired picture pixel by pixel: the engine puts it in `ctx.colorMaps[key]` (a mask arrives as an image) and `ctx.params[key]` stays the node's own swatch. Use `colorSources(ctx, keys)`
  from `lib/color-source.ts`: spread its `uniforms`/`textures` into `ctx.gpu.pass` and prepend its `wgsl`; the shader then calls `<key>_at(uv)` (straight sRGB rgba) where it used `u.<key>`
  (`wiredColors` is the variant that leaves the shader and uniforms untouched while nothing is wired). The picture is stretched over the node's output frame and sampled with `sampleCrisp`.
  The WGSL differs only by which keys are wired.
  `perPixel: true` = it always did: an absent `convert` and the old default ways ('picture-colors' / 'mask-colors') are per pixel too. `perPixel: 'new'` = it learned it after projects were
  saved with it: only 'picture-pixels' / 'mask-pixels' is per pixel, an absent `convert` still gives the average (`readsPerPixel` in `conversions.ts`). Give any setting you convert later `'new'`.
  The editor writes the pixel way on a wire a person makes (`Editor.maskWay`); the chip menu offers "per pixel" and "average color".
  (2) Every other color slot (a color param without `perPixel`, a real `color` input such as Separate Color) takes ONE color. A picture or mask a person wires there gets an **Average Color**
  node (`math/average-color`) in between, with real wires in the same undo step (an Average Color already fed by that picture is reused; `lib/colorSlot.ts` decides). Old projects, and wires made
  by code with no `convert`, still get the picture's AVERAGE color in the wire (straight RGBA, alpha averaged, premultiplied average then un-premultiplied) from one 16x16 GPU reduction, kept per
  upstream result key + port in a 256-entry LRU on the Engine (`Engine.colorReductions` counts reductions), so a still picture is reduced once. The picture's identity is part of the node's key.
  A wire with a pixel way keeps it through groups (`group.ts` flattening).
  (3) A `color` wire into an `image` input
  (normal, multi or lazy / `ctx.pull`) arrives as a flat canvas-size picture, exactly Solid Color's output with nothing wired into Size from; it is made inside the consumer's GPU scope, so nothing is created when
  the color goes into a color slot. Solid Color is hidden (folded into the Color node, `math/color`, category Generate); old projects are unchanged. (4) New nodes with color params should use `colorSources`
  and set `perPixel: true` (`'new'` for a setting that already shipped). 3D nodes: a wired picture is not read per pixel on screen; it wraps the object like the Material's Color map: `withPictureColor(material, picture)` in `lib/gen-material.ts` (a Material that has its own Color map wins).

- **Number settings that read a picture per pixel (`NumberParam.perPixel`).** A number setting normally takes no wire at all. One marked `perPixel: true` accepts a picture or mask on its pin (`numberMapPort` / `canConnectPort` in `define.ts`, the one rule used by `graph.ts`, groups, the wire drag and the MCP check; no number wires, no conversion). The node gets the picture in `ctx.numberMaps[key]` and it is part of the node's key; brightness 0..1 runs across the setting's range and replaces the slider's value. So far: ten sliders of Material (Physical).

- **`InputDef.sizedByFirst` (multi input): the first wire decides the frame for the others.** The engine evaluates the wires after the first with a sub-scope whose canvas is the first picture's size (`scopeSized`), so a Color or a generator with nothing in Size from, upstream of those wires only, is made that big (Stack Layers: Color -> Transform on a portrait picture covers the portrait). Nothing outside that input's wires sees it. Known limit: a `pull` at another proxy from inside that sub-scope falls back to the project frame.

- **`ctx.pull(input, { proxy })` evaluates an input at another resolution.** `proxy` is ABSOLUTE (a factor of the full frame, the same number as `EvalRequest.proxy`; clamped to 0.05..1),
  not relative to `ctx.proxy`; it can be combined with `seconds`. The engine makes a sub-scope of the same evaluation with that proxy: canvas size (`proxySize` in `lib/proxy-size.ts`, the ONE
  rounding rule shared with the player's `scaleSize`), unit, source decoding and the structural-signature memo follow it; the node memo is per proxy and shared by every pull at that factor in the
  evaluation. Cache keys already contain the canvas size and unit, so a result made at factor X is found again by anyone who asks for X (a plain evaluation at that proxy, another Render Scale
  node) and a static upstream stays cached across frames. `ctx.canvasAt(proxy)` gives the canvas (width, height, unit) at a factor. Render Scale (`transform/render-scale`) is the user of it:
  it pulls its lazy input at `want` and enlarges the result to what the input would have been at `ctx.proxy` (same size by the canvas ratio, unit by the unit ratio). Composition rule:
  `scale` is absolute; `want = match ? min(scale, ctx.proxy) : scale`. So at export / paused (`ctx.proxy` 1) the look is exactly `scale`; during a coarser playback proxy "follow the preview" never goes finer
  than the scope (cheaper, a faithful approximation); nested Render Scale nodes do not multiply, the coarsest wins (an inner one that has nothing coarser to do passes the picture through with zero passes);
  `want == ctx.proxy` (100 %, or already that coarse) is a pass-through of the same texture. Known limit: the output size is predicted by the canvas ratio, so an upstream whose size does not follow the proxy
  (Pixelate's small art grid, a fixed-size source) is enlarged by that ratio rather than to its true full size; `mix` < 1 pulls the true picture too and then uses its exact size. The result of a pull
  at another proxy is a normal retained value (valid during `render`).
- **Playback preview = the whole graph at a proxy, enlarged by the viewer.** The player evaluates the graph with `EvalRequest.proxy` (levels 100 / 75 / 50 / 35 / 25 %), draws the small texture into a canvas of that size
  and the browser enlarges the canvas (CSS `image-rendering: auto` = bilinear below 100 % zoom, `pixelated` = nearest at 100 % and above). `Player.renderFullFrame()` ("Full res" in the viewer, Shift+R) renders the current frame once with
  proxy 1 (or the Output's pixel grid) and quality `'final'` and keeps it until the frame, graph or view changes or playback starts. The viewer's "Keep this look" adds a Render Scale node at the preview's factor, so the export matches.

- **Temporal recursion = bounded fold + `ctx.previous()`.** A node that feeds its own output back (video feedback, datamosh) is still stateless:
  define the result as a pure fold over a bounded window of input frames that depends only on the frame number, and set `usesPrevious: true`.
  `ctx.previous()` then returns this node's own first image output for frame - 1 when the engine still holds it (same node, params, upstream
  structure, size, quality, item), else null. Use it only where the fold satisfies `out[f] = step(in[f], out[f-1])` exactly, so cache and fold give
  identical pixels (test it: play forward on one engine, compare with a cold engine per frame). A window must not slide, and it must not RESTART
  with a cold fold during playback (that is a periodic stutter: up to 2K + 1 passes once per K frames): keep TWO staggered windows instead (Feedback:
  epochs of K frames; A = the fold from the start of the PREVIOUS epoch, the output, B = the fold from the start of the current epoch; at an epoch start
  A continues from B's state and B starts over), so forward playback is a constant 2 passes per frame and a cold evaluation reproduces it bit for bit
  (it folds A and B from their own starts, sharing every pulled frame). The second window travels in a hidden image the render returns under the reserved
  name `carry` (not in `outputs`, never shown or wired; kept with the cache entry) and is read back with `ctx.previous({ carry: true })`.
  `ctx.previous({ wrap: true })` makes frame 0 of a looping project see the LAST frame (default: frame 0 has none, other nodes rely on that); a node whose epoch
  schedule is periodic in the loop length (the last epoch takes the remainder, `epochs = floor(N / K)`) then continues across the seam with no cold fold, and frame N is frame 0.
  Do not combine with `maskable` (the cached result is already mixed), and
  skip `previous()` when any param socket (or a wired Warp picture) varies with time (`ctx.inputVaries(param)`). Index: `Engine.selfIndex`, bounded to 512 entries.
- **`ctx.inputVaries(input)`** says whether an input changes with time (`false` = a still: same picture every frame). Use it to skip pulls and
  not read `ctx.time` at all for static inputs, which keeps the node's own result static and cached. Valid after evaluation (normal inputs) or
  after the first `pull` (lazy inputs).
- **Slices in one pass.** The GPU layer has no texture arrays: bind up to 8 slices per pass (`lib/time-slices.ts`, `SLICE_GROUP`) and accumulate in
  rgba16float, so N slices cost ceil(N / 8) passes, and pull each distinct frame once.
- **Optical flow encoding** (`lib/optical-flow.ts`): rg = motion from the previous to the current frame as a fraction of image width / height per frame
  (right / down positive), b = luma of the current frame at flow resolution (reused through `ctx.previous()`), a = 1; rgba16float at the flow grid.

- **Many copies are one pass, one draw.** Duplicating nodes (Array, Scatter, Infinite Zoom, Kaleidoscope) inverse-map each output pixel into the few copies that can
  reach it (the cell it falls in plus a small neighborhood, composited back to front) instead of drawing every copy. The neighborhood size and every other number are uniforms,
  never WGSL text, so cost does not grow with the copy count and dragging a slider compiles nothing. Where exact inversion is impossible the node says so (Array with per-copy
  steps is exact up to 25 copies per axis, local beyond). Shared math lives in `lib/copy-wgsl.ts`.
- **A loop test must look across the wrap.** The clock wraps (`phase` of the last frame + 1 is 0), so comparing frame 0 with "frame N" compares a frame with itself and proves
  nothing (the old `loopCheck` did exactly that, so many "loops seamlessly" tests were vacuous). `t.loopCheck(type, params, inputs, opts)` in `testing.ts` is now THE loop test
  (`seamRatio` in `lib/copy-testutil.ts` is the same call with the older argument order). It renders frames 0..N-1 of a loop of N frames with Loop on and returns
  `wrap` (frame N-1 -> 0), the ordinary steps (`typical` = median, `max`, `mean`, `steps`), `seam = wrap / max(largest ordinary step, floor)` (a loop is `seam <= LOOP_SEAM_OK`),
  `motion` (largest difference between frame 0 and any other frame: a still picture must not pass), `worst` (the worst frame pair, `from -> to`, flagged when it is the wrap) and a
  one-line `text` for assertion messages. Pictures, numbers and vectors are measured (`port` picks the output). `exact: true` also evaluates frame N and beyond and reports
  `exactDiff` (0 = periodic bit for bit). Inputs may be `{ node: 'id', params }` (a registered node, e.g. a moving test source) as well as still pictures. A node that cuts by
  design (key frames, interleaved sources, a field order) is asserted with `exact` only. `__tests__/loop-audit.test.ts` is the table of every animated node with awkward values
  at 24, 37 and 96 frames, and writes the inventory `loop-audit.tsv` to the OS temp dir; `AUDIT_LOOP_OFF=1` runs the same table with Loop off to show what snapping fixes.
  `__tests__/loop-off.test.ts` holds checksums recorded before the snapping work: with Loop off the same params give the same pixels.
- **Whole levels / cells / spacings per loop.** Infinite Zoom (levels), Array (cells), 3D Array (spacings) take integer `cycles` params. A per-copy color that travels with the copy
  only loops when its period divides the travel: with Loop on this is now closed for the user (see "Loop snapping"); "color follows the depth on screen" still always loops.

- **Changing FPS keeps the look** (`lib/fps-retime.ts`). The transport promises that FPS changes no speed, but some settings count PROJECT frames. Such a number param says so with
  `perFrame` (`count`, `add`, `multiply`, `lose`, `spread`; see types.ts, with `perFrameWhen`, `perFrameKeep` and `perFrameStride`). When the user changes FPS, or a first clip sets
  it, `retimeForFps` rewrites those settings in the same undo step (also inside groups and in exposed group values) and one message says how many. Nothing in rendering reads the
  mark, so there is no upgrade step and saved projects stay pixel identical. A memo kept by the editor makes 25 -> 30 -> 25 give the same numbers back. A node with a stored bake
  is left as it is. Mark every new setting that counts project frames; not quality settings, a source's own frame rate, or print and export settings.

- **Speeds: per loop or per second** (`lib/rate-clock.ts`). Every number param with `unit: 'cycles'` can be counted **per loop** (the default: whole repetitions of the master loop, so it
  closes by construction) or **per second** (any fraction, independent of the Loop; runs on without a jump while time runs on, and jumps where the project starts over unless rate x project
  length is whole, which the control says: "jumps at the loop point"). `defineNode` adds a hidden enum param `<key>Rate` ('loop' | 'second') after each such param; it is never a row, socket or
  advanced setting, and while it says 'loop' the engine leaves it out of the resolved params, so saved files render, key and hash exactly as before. In per second mode `coerceParam` does not
  round the value and lowers a positive `min`. A group that shows a speed carries its choice. `rate: false` opts a param out (loop-sync's plays per loop).
  **Rule for new nodes:** never write `value * ctx.time.phase`. Ask `rateClock(ctx.time, ctx.params, key)` and use `c.cycles * c.phase`; round or close things only when `c.loop` is true
  (`wholeCycles(c.cycles, c.loop)`); call it only when the value is not 0, so a still node stays cached. Spin and the 3D deform have `spinPhase` / `deformPhase` (one position per axis).
  Do not let anything else the speed drives depend on the loop length in per second mode. `__tests__/rate-shard-*.test.ts` renders every node with speeds per second at Loop 4 s and 7 s and
  requires the same picture; `__tests__/rate-clock.test.ts` pins the per loop bytes. A new param with a unit in its name ("per loop") is a mistake: the unit is the button.

- **Loop snapping** (`lib/loop-snap.ts`; pure, unit-tested; every node uses it instead of ad-hoc rounding). One-click looping: with the project's Loop switch on, an animated node repeats
  exactly over the project length whatever numbers the user typed. With Loop off every function returns its input and nothing changes (there is a checksum test). The rules:
  1. **Rates per loop**: rounded to the nearest whole number of cycles (half away from zero), never to 0 unless the user's value is 0 (0 < |v| < 1 goes to +-1): `wholeCycles(rate, loop)`.
     A socket can feed a fraction into an integer param; `wholeCycles` makes that safe. **Rates per second** (Subtitles motion Hz, Retime stop-motion fps): `cyclesPerLoop(rate, loopSeconds)` /
     `hzForLoop`, the nearest whole number of cycles that fits the loop, same minimum.
  2. **Periods in frames** ("every N frames", hold, key frame, boil poses): `epochOf(frame, frames, period)` shortens the LAST epoch so the sequence restarts exactly at frame 0, or
     `snapPeriod(frames, period)` takes the nearest divisor of the frame count. A hash per frame uses the frame index modulo the loop (`loopFrame`, `loopFrameOf`). A cycle of poses is
     `cyclePose(epoch, epochs, poses)`: any pose count closes over any length (a prime loop length no longer collapses the boil to one pose).
  3. **Compound things close TOGETHER.** A spatial or temporal cycle with a discrete sequence riding on it (palette length x levels travelled, hue step x travel, copy color steps x scroll,
     brick offset x scroll, mirror flips x scroll) must have the combined state at frame N equal frame 0. In order of preference: (a) `closeSequence` rounds the travel to a multiple of the
     sequence (within +-50% of what was asked), (b) the sequence DRIFTS by the remainder over the loop (`closingDrift`, `closingTurns`: a color index `k + drift * phase`), (c) the sequence is
     STRETCHED so its period divides the travel (`stretchedStep`, `stretchedTurns`). Things that are picked, not blended (jitter, sprite sheet cells, time slices) cannot drift: the scroll is
     rounded to whole tiles with `snapMultiple`. Per node: **Infinite Zoom** has `colorLoop`: Drift (default; `zoomLoop`), Snap travel, Stretch palette, for the palette AND the hue step;
     the layer range also follows the travel (a rising travel and the deep end of a falling one are drawn) so any whole travel closes. **Array**: color steps ride on a copy index that moves
     toward the index of the cell the copy ends the loop in; a finite scrolled Grid wraps inside its own box; an odd vertical scroll with a brick offset slides alternate rows sideways; an odd
     horizontal scroll with mirroring turns the copies over (`arrayLoop`). **3D Array**: the card color index moves toward the slot index (`array3dLoop`). **Kaleidoscope** log-polar: Spiral twist
     x Fall gets a slow extra turn that makes it a whole number of arms; a fractional mirror Scroll is rounded (`kaleidoscopeLoop`). **Retime**: speed is a whole number (even for ping-pong),
     stop-motion fps a whole number of held frames per loop (`retimeLoop`). **Subtitles**: wave / float Hz (`subtitleMotionHz`). **Particles**: a layer's grid drifts by whole cells per loop, so the random properties of a particle are hashed from its cell MODULO that drift (`driftKey`: the lattice Z^2 / <n> is Z x Z_g), otherwise the end of the loop is a different scatter from the start (found by the new loop test; Loop off hashes the cell itself as before).
  4. **Nodes that pull other times** (Echo, Feedback, Frame Blend, Slit Scan, Time Displace, Motion Smear, Time Offset, Loop, Retime, Rgb Delay, Feedback Trail, Datamosh, Array time slices) wrap the
     pulled time modulo the loop when Loop is on (`wrapSeconds`, `pullFrames`, `pullSliceFrames`). Phase-driven noise is periodic by construction (`loopNoise` walks a circle, speed is only its radius).
  5. **Discontinuous by design** (Frame Interleave, Motion Smear key frames, Digital Glitch events, Media Timeline edits, interlace field order): the SEQUENCE still closes (frames are wrapped
     before the pattern is read, epochs restart at frame 0) even though the content cuts; an odd loop length cannot alternate fields perfectly and shows one held field at the seam.
  6. **Visibility.** When snapping changes what the user typed the node's `summary(params, wired, clock)` says so briefly ("speed 2 → 3 to loop", "colors drift 1/loop to close"). `clock` is
     `{ loop, frames, fps }` (`LoopClockInfo`), passed by the node view; a caller without it gets the plain summary. The notes come from the same pure function the render uses.
  7. **Cost.** Snapping is arithmetic on uniforms: no pass, no texture, no new shader per value (test: pipelines created stay 0 while Loop and numbers change).
  Not auto-looped, listed in the audit test: live input (phone motion / camera, webcam, URL streams, audio / MIDI bridges) and recorded takes (they have their own loop blend), footage readers
  (Media In, Sprite Sheet: their own Loop option), analysis frozen at one frame, a Cache serving a bake, Custom Shader (the user's WGSL).
- **A node that draws geometry itself** (3D Array) creates its pipeline once per device (WeakMap, like `model-render.ts`), draws with `instance_index` and no instance buffer, uses
  the pooled scratch buffers / textures, caches its bind group per (uniform buffer, texture), and refuses counts above a stated cap with a readable error.
- **Per-copy time offset** needs no lazy input: `ctx.pull('image', { seconds })` works on a normal required input (as in Echo). Bind a fixed number of slices (8) and pull each
  distinct moment once, never per copy.
- **Batch items are not visible to a node** (rule: nodes never see lists of images), so "each copy shows a different item" is done with a sprite sheet (columns x rows) in the
  input picture, not with the batch.

- **Color grading is linear-light and gamut-aware, from one math file.** `lib/color-math.ts` holds every constant and formula of the grading nodes (white
  balance, saturation, lift/gamma/gain/CDL, exposure, curves, color spaces, `.cube` LUTs, the qualifier) as plain TypeScript, `lib/color-wgsl.ts` generates the
  matching WGSL (`COLOR_WGSL`, functions prefixed `cg_`) from the same constants, and the tests compare the GPU result with the TypeScript reference. A color
  node says in its hint which space it works in. Saturation changes never clip: chroma is reduced toward the gray of the same lightness (`cg_gamutLC`). Curve and LUT data go
  through `gpu.dataTexture` (cached by content) and the tables are memoised by content in `color-math.ts`, so dragging a slider that is not a curve uploads nothing.
- **Analysis frozen at a chosen frame** (White Balance "Automatic") pulls the input at a fixed time, reads a tiny downsample back once, and memoises the estimate by
  (node id, `ctx.inputSignature`, frame, method, batch item): a pure memo of a pure function, so the cast never flickers and playback does not stall on a readback.
- **A new asset kind is three small edits**: the `accept` / `kind` unions in `types.ts` (`lut` was added for `.cube` files), `detectKind` + `probe` in `io/library.ts`, and
  `fileMatches` / `ACCEPT_*` / `isSourceFor` in the UI. The node reads the bytes with `host.assetBytes` and memoises the parse in a `WeakMap` keyed by the returned buffer.
- **Compute-based scopes** (`nodes/color/scope.node.ts`): decimate with one `gpu.pass`, count with an atomic compute pass into a pooled cleared scratch buffer, draw with a
  second compute pass into an `alloc`ed storage texture; both passes share one command encoder. The two bind groups are created per render (not cached): acceptable for a
  node that only renders when asked to be looked at.
- **Specks (dropouts, dust, scratches)** live in `lib/specks.ts`: `SPECK_PARAMS` (the "Dropouts / specks" group), `speckUniforms(params, { amount, unit, time })` and the WGSL `SPECKS_WGSL` (`spField` + `spApply`). Analog Video draws them inside its tape pass, the Specks node in one pass of its own. They are laid on scan lines of 2 unit pixels (resolution independent), hashed from (seed, flicker epoch, line, slot) so they loop by whole frame indices, and every setting is a uniform (no recompiles). Reuse it for any new "particles on the picture" effect instead of writing another hash-and-rectangle loop.
- **Boil / loop-friendly jitter**: a node that moves something by a hash of the frame (Texture Overlay) takes its pose from `frame mod poses` and reduces `poses` to a divisor of the project length (`lib/boil.ts` `wholeCyclePoses`), so the pattern repeats a whole number of times per loop and the seam is exact. Read the clock only when the effect is on (`boil > 0`), so a still texture stays cached.
- **Optional reference image input** (Remove Printed Guide `original`): sample it with the same `uv` (it may be another size); when it is not wired, bind the main image to the second texture slot and branch on a `hasOrig` uniform, so one shader serves both cases (no recompiles, rule 24).

- **The 3D family** (3D Object, Image to 3D, SDF 3D; `lib/gen-3d.ts`, `gen-deform.ts`, `gen-sdf2d.ts`, `gen-material.ts`). Raymarched members generate ONE shader per STRUCTURE
  (which shapes, which Deform features, which pictures are wired, which Material model) and push every number through uniforms, so a slider never compiles anything (a feature
  that is off is not in the shader at all; the first non-zero value switches it on once). They share the camera input, the lights, cel shading and spin conventions of 3D Object,
  a bounding-volume early-out before the march, a step cap, edge anti-aliasing from the closest approach of near-miss rays (no 4x supersampling unless `quality: high`) and a `draft`
  quality that marches at half resolution.
- **`optionalOutputs` + `ctx.wants(output)`** (kernel seam, 6 lines in `engine.ts`): an output that costs extra work (the 3D nodes' `depth`) is only produced when a wire leaves it or
  it is the evaluated port. The set of wanted optional outputs is part of the cache key, so wiring one later re-renders the node once; unwired it costs nothing.
- **Depth encoding** (the `depth` output of the 3D nodes): `rgba16float`, r = g = b = distance from the camera position to the surface along the viewing ray, in scene units
  (linear; the default camera sits about 4.5 away, objects are about 2 wide), a = 1 where a surface was hit and 0 elsewhere (rgb = 0), not premultiplied, not anti-aliased, one ray
  per pixel. Custom 3D models drawn by 3D Object are rasterized and produce no depth output; the 3D Scene does produce one for any model (rasterized, perpendicular distance for an orthographic camera).
- **Deform group** (`DEFORM_PARAMS`, `dNoise`... `dLowFi`): shared by 3D Object (primitives: a change of the distance function; custom models: the vertex shader), Image to 3D and
  SDF 3D. There is deliberately no standalone Displace 3D node: nodes pass pictures and cameras, not meshes, so there is nothing for it to deform. Amounts are scene units;
  animated parts take whole `cycles`. Raymarched members shorten the march step by `deformStepScale`, because a deformed distance is no longer exact.
- **A value type that carries pictures (`material`)**: `MaterialValue` is plain numbers plus optional `ImageValue`s. The kernel identifies it in cache keys by the key of the node
- **One BRDF, many users (`lib/gen-material.ts`).** `matShade` is generated once per material STRUCTURE and called by every user: the raymarched nodes (`materialWgsl`), the rasterized ones (custom models in `model-render.ts`, 3D Array cards: `materialRasterWgsl` / `materialRasterData` / `materialRasterLayout` / `materialRasterGroup`, one pipeline pair per structure, every number in a 12-vec4 uniform buffer) and flat pictures (Material 2D: `materialWgsl(m, { lightArgs: true })`, so a second light is one more call, not a second shader). Rasterised users add `{ mesh: true }` for the model's own UVs (`gMeshUv`, tangent frame from screen derivatives). A new user supplies its own surface normal, view ray and object-space position; it never copies the lighting. The height fields of flat pictures (bevel from a jump-flood distance field, brightness, a height picture, a wired normal map) live in `lib/gen-surface2d.ts` and are shared by Material 2D and Normal Map; normal maps are OpenGL (green up) everywhere unless a node says otherwise.
- **The Physical material (`lib/gen-physical.ts`)** is one WGSL text of pure functions over `struct Phys` (linear light), used by the normal picture (`gen-material.ts`, `model-render.ts` `FS_PHYSICAL`: own sun / lamp loop, the surroundings by 64 fixed samples of the same lobes) and by the raytracer (`RT_MAT_PHYSICAL`, numbers in the extended record). A change to a lobe goes in that file, so both pictures change together; its albedo tables belong to exactly these lobes. Which lobes are non-zero is part of `materialKey`, every number is a uniform. Subsurface is a wrapped diffuse (normal) and a share passed through (raytraced) until a real random walk replaces it.
- **Mix Material (`lib/mat-mix.ts`)** turns both sides into Physical numbers (`toPhysical`) and bakes what differs into the same pictures a Physical material has (colour + opacity, packs, normal, emission), over one tile: the larger texture tile, the other side repeated a whole number of times and turned in quarter turns. Settings without a channel take the mix's average. `maps.height` (the Material's Height map) is kept only for its blend by height; no shader reads it.
- **Displacement (`lib/mesh-displace.ts`).** A Physical material whose "Height does" is not Bump carries `maps.relief` (rgba16float, r = moved distance in scene units: Height level + (h - 0.5) x Bump height) and `phys.reliefMode`. `renderModelPartsFull` replaces such parts' meshes before anything else (framing, shadows, rays, depth): welded by position, split by edge error up to a triangle budget (300k in the viewer, 100k on a phone, 1.5M final, 40k while the height changes with time; in the viewer a setting that is still changing draws a 40k draft, marked provisional, and the full mesh follows when the next render asks for the same; after 6 follow-ups in a row that each bring a new relief picture with nothing edited (`RenderCtx.doc`) and time standing still, it stays a draft and stops asking), moved along the angle-weighted normals. The height is read where `phPlace` puts the pictures, so the two must change together. `phys.mapPlace` 'wrap' (Wrapped box) is Box with a shift and a sign per side, so the pictures run round the upright edges; it is placed by the part's own mesh bounds (`wrapBounds`; a displaced mesh keeps them in `placeBounds`), and is Box where there are none (SDF, flat pictures, meshes rewritten every frame). `phPlace`, the raytraced `physFaces` and `placement` share it. `phys.mapPlace` 'fit' (Fit to pieces) is no shader code: `lib/mesh-pieces.ts` (`fitPiece`) lays each separate piece of the mesh as a box of its own in UVs (`phys.mapTiles` = bricks across and courses up per copy, laid as Texture Tiles' Brick layout; whole courses bottom to top, whole half bricks per side, corners a quarter brick off the joints, one seam at the back), and the part's Material is switched to 'uv'; where the UVs cannot be replaced (no mesh, posed or rigged, a model with its own textures) 'fit' reads as 'wrap'. Before the split the height is slope limited (`limitSlope`: nowhere steeper than `phys.reliefSlope` (degrees; 56 = 1.5) in scene units on the surface), so steps get a shoulder, thin spikes go and at 56 textures stretch at most about 1.8 times; the normal picture is not limited. Only the drawn picture uses it: the parts on the 3D Model wire keep their own mesh, and the 3D Object's own picture, posed and rigged models are not moved (a note says so). Mix Material mixes relief in scene units (a side without one is 0).
  that made it (never by stringifying it) and keeps its pictures alive (`retain`/`release`) for as long as that node's cache entry lives, exactly like an image output.
- **Small signed distance fields of a picture on the GPU** (`lib/gen-sdf2d.ts`): jump flooding on a grid of at most 512 cells (about 2 + log2(grid) tiny passes, recycled as they go),
  r = signed distance in grid cells (negative inside). A blocky variant reads the occupancy grid for exact staircase edges (pixel art), a smooth variant blurs the lattice out of
  the zero contour. Made per render of the node that needs it; static pictures hit the node cache.
- **A lazy multi input hides its wire count from the node.** A node that picks one wire per frame (Frame Interleave) cannot see how many wires it has, so the editor keeps a hidden `count` param in step with the wires (and fills a hidden length from the first wired Media In) in `lib/interleave-graph.ts`, called from `reconcileMediaEdits`. A node built programmatically (tests, CLI graphs) must set `count` itself. The frame math is one pure function (`lib/interleave.ts`) that the node, its summary and the tests share; the hand-written 12-frame tables in its test are also the spec in RECIPES.md.

- **Phone sensors are a bridge channel, not a new mechanism.** `Host.signal('phone.<session>', channel, seconds)` (the same `Host.signal` as audio bridges; the router answers `phone.*` ids from the live
  motion store, directly and never from the per-frame history, and answers 0 during an export; the channel `export` is 1 there and `live` is 1 only while packets arrive). Nodes that read it declare
  `liveTick` (so the player re-renders them) and a recorded take as a JSON param (`lib/motion-take.ts`), read as a pure function of `ctx.time.seconds`: a node with a live source must fall back to its
  take in an export and throw a plain message when there is none. Smoothing is asked of the bridge by channel name (`yaw@0.35`), never kept in the node.
- **Rotation order of 3D Object is Rz * Ry * Rx** (`rotationZYX`). Anything that wants to drive `rotX / rotY / rotZ` from an orientation uses `objectRotation(q)` in `lib/motion-math.ts`, which is tested against that matrix.

- **Process mode** (`NodeDef.process`; kernel: `engine/process.ts`, scheduler and store: `io/processes.ts`). A node may declare a long job that runs OUTSIDE the per-frame render path (a bake, a whole-clip analysis, a model).
  Until it is done the node shows a stand-in; once done it serves what the job stored. Bake (Cache / Bake) and Track ("Analyze clip") are the two built-in users.
  ```ts
  process: {
    title: 'Analyse clip',
    standIn: 'bypass' | 'preview' | 'last' | 'placeholder',   // what shows until the result is done
    required?: 'always' | 'once-run' | 'never',               // does an export need it? default 'always'
    auto?: boolean,                                           // start by itself when stale (default false: the user presses Process)
    gpu?: boolean,                                            // GPU-heavy: one such job at a time (default true); false = CPU only
    signature(params, inputSignatures): string,               // identity of what the result depends on (leave display params out)
    run(job: ProcessCtx): Promise<{ meta?: Record<string, unknown> } | void>,
    estimate?(params, project): { frames?, bytes?, note? },
    handle?: { read, write, clear },                          // where the result handle lives in params (default: the reserved param `__process`)
  }
  ```
  - **`run` gets a `ProcessCtx`**: resolved `params`, `options` of this run, `fps / frames / duration / loop / canvas / item`, `host`, `gpu` (`device`, `read`), `signal`,
    `progress(fraction, note?, detail?)` (UI only), `yield()` (call it between units of work: it lets the UI breathe and waits while the user plays back or drags),
    `pull(input, { frame | seconds, wire, proxy, quality })` (evaluates what is wired to an input at any time and size; call `release()` on what it returns) and `encodeImage`.
    Results are written with `store.sequence / blob / json / array` and are only STAGED: they become visible, atomically, when `run` resolves. A canceled or failed job changes nothing and the previous result stays.
    The store is the one the bakes always used (hidden assets owned by `bake:<project>:<node>`, persisted in IndexedDB); the scheduler turns the staged items into the `ProcessResult` handle
    (`signature`, `items` = ids + sizes, `meta`, `bytes`, `createdAt`, `seconds`) and the UI writes it into the node's params, so it is saved with the project, survives reloads, and exports and the CLI see it.
  - **`render` gets `ctx.process`** (only on nodes that declare `process`): `state` (`none | queued | running | done | stale | failed | missing`), `result`, `servable`, `frame(name, i)`, `bytes / json / array(name)`
    and `standIn()`. `bypass` = the first picture input passed through (a lazy input is pulled); `placeholder` = a striped, canvas-sized "processing" card with the title and (when the host can rasterize text) a percentage;
    `preview` = the node's own cheap approximation (render decides from `state`); `last` = the previous result is also served while stale or re-running (`servable`). `standIn()` is the fallback for all of them.
    Make every input a process node reads from only through the store `lazy`, so a node that serves its result does not evaluate what feeds it (Track and Cache do exactly that).
  - **Cache key**: the process state and the identity of the stored result (`state | signature | createdAt`) are part of the node's key, NEVER the progress. Finishing a job therefore re-renders exactly this node and what is downstream,
    and a running job costs the graph nothing. The placeholder's percentage is the one exception, quantised to 10 steps, so a placeholder node re-renders at most 11 times per job.
    A node without `process` pays nothing: the engine does one field check per node.
  - **Staleness**: the stored signature differs from `signature(params, inputSignatures)` now -> `stale`. The result is kept, the badge says so, `standIn` rules apply, nothing restarts by itself (unless `auto`).
    An upstream process finishing writes its handle into its params, which changes everything downstream's structural signature: a downstream process is then stale too (it depends on that result), as it should be.
    `missing` = the handle exists but its stored data is gone (cleared storage, another machine): the stand-in shows and the panel says so.
  - **Export rule**: an export must never silently contain a stand-in. `pendingProcesses(graph, registry, status, outputs)` lists the processes upstream of the outputs that are not done and that `required` asks for
    (`'never'`: the stand-in is exactly what the node computes, Cache / Bake; `'once-run'`: only once a result is referenced, then losing or outdating it must not fall back, Track). A process that is done and reads only lazy inputs hides what is before it.
    The app exporter stops with a `ProcessPendingError` (the list) unless the request says `runProcesses: true`, in which case it runs them first and reports each result through `onProcessResult`; the editor asks the user first.
    The CLI fails with the list unless `--process` is given (it then runs them in memory for that render only; processes that store picture sequences cannot run headlessly).
  - **Scheduler** (`ProcessScheduler`, pure): FIFO; ONE GPU-heavy job at a time (`setConcurrency`), CPU jobs (`gpu: false`) run beside it (2); one job per node. Jobs belong to a project + node. They HOLD at their next `yield()`
    while the player plays, the user drags, rendering is paused (safe mode) or another project is open (a project switch clears the engine cache and trims the GPU, so a job running on would thrash it): the job keeps its place and
    resumes by itself, a held job gives its slot to a runnable one. A job's results are staged and committed atomically when it finishes. A job may also keep unfinished data of its own (`ProcessCtx.partial`: hidden assets of the node, only read back by a run with the same signature and batch item, dropped when the job finishes or is cancelled, kept when it fails): Cache simulation uses it to save its frames and the whole solver state every 30 frames, so a run cut short (card lost, app left or reloaded) goes on after the last save instead of from zero; the result is byte-identical. A job that has no such data restarts from zero. While the page is hidden background jobs wait at their next `yield()` (on a phone every job does) and go on when it is shown again (`ProcessRuntimeDeps.visibility`). Cancel, retry and dismiss are scheduler operations; failures keep their message.
  - **Background jobs and `backgroundInLive`.** A job can run with `background: true` (`ProcessRunOptions`, `JobSpec`): it does NOT hold the player (no `player.hold()`, so the frame cache stays; no trim, no export mode), playback does not hold it, and at every `yield()` it waits for `player.waitForSpareTime(estimate)` (estimate = running average of the job's own time between yields, 30 ms to start), so it only uses the GPU's spare time between frames. It still holds for dragging / editing, paused rendering and another open project. The one-at-a-time GPU rule is unchanged, but a job the user asked for starts before a queued background one, and pressing a node's Process button takes over from its background job. While any background job is queued or running the runtime tells the player (`setBackgroundBusy`) so Fill cache waits. `ctx.process.background` is true while one is queued / running for the node (a flag in the cache key, never the progress): the node must NOT compute its expensive live version then; it serves its stored result even if stale, else `ctx.process.standIn()` (the striped "Caching in the background" card with the percentage, 10 steps). A node opts in with `process.backgroundInLive: true`: in a project whose `workMode` is `'live'` the editor (`ui/store/processes.ts`, pass 5) starts the job by itself when the node is `none` / `stale` / `missing` and sits upstream of an enabled output or the viewed node (`backgroundCandidates`, pure), once the graph and view have been unchanged for 1.5 s; a later edit that changes the signature cancels the running job and starts again after the pause; a job the user cancels, or that failed, is not started again until the node changes; leaving Live cancels them. Render and Both projects never start anything by themselves. Finishing writes the result like any job, `paramsOnDone` included. `liveNote` gives no live warning for a node being cached in the background. A job that needs exact frame decoding or the whole GPU should not be a background job.
  - **Writing a process**: keep `signature` cheap and free of display params; put the heavy loop in `run` with a `yield()` per unit; stage results, do not write anywhere else; have `render` serve `ctx.process` and fall back to `standIn()`.
    A test needs the harness plus `MemoryProcessLibrary` and `ProcessRuntime` (see `io/process-mode.test.ts`, a 12-frame job served from the store with zero upstream renders).

- **Gaussian splats** (`lib/splat-*.ts`; nodes Gaussian Splat `splat-3d` and Image to Splats `image-to-splats`). `SplatCloud` (`lib/splat-cloud.ts`) is structure-of-arrays f32 in the FILE's own frame: positions, linear scales,
  unit quaternion (w, x, y, z = `rot_0..3`), base color (display-referred, `0.28209479177387814 * f_dc + 0.5`, not clamped), opacity (sigmoid), optional spherical-harmonics DEGREE 1 (`sh1`, 9 floats per splat; higher degrees in a file are read past
  and discarded), exact bounds and robust "core" bounds (1..99 percentile box, 99th-percentile radius) that ignore floaters and drive the node's fit and framing. Parsers are pure functions of bytes (`lib/splat-ply.ts`: standard 3DGS binary `.ply`,
  antimatter15's 32-byte `.splat`; compressed, ASCII, big-endian, SPZ/gzip and non-splat PLYs are refused with a readable `SplatError`) and the node memoises the parse per `ArrayBuffer` like 3D models.
- **A splat asset is a standard 3DGS `.ply` (hand-off for reconstruction).** Asset kind `splat` (`accept: 'splat'`, extensions `.ply`, `.splat`) was added the usual three ways (types.ts unions, `detectKind` / `probe` in `io/library.ts`, `fileMatches` /
  `ACCEPT_*` / `isSourceFor` in the UI). A later process that trains or reconstructs a cloud (from video) builds a `SplatCloud`, writes it with `writeSplatPly(cloud, '+y')` (properties x y z nx ny nz f_dc_* f_rest_0..8 opacity scale_* rot_*, binary little endian,
  `comment up +y` so the node's automatic orientation needs no guess) into the asset library, and Gaussian Splat picks it up through its `file` param; nothing else in the engine changes. Write in the tool's frame (y up) or say so in the `comment up` line.
- **Splat order is the cost; sort only when the view changes.** Sorted mode orders centers back to front by depth along the view direction with a 16-bit counting sort on the CPU (`sortBackToFront`; about 2 / 13 / 25 ms for 100k / 500k / 1M splats; ties keep index order,
  so it is a pure function). The sort is keyed by the cloud id and the SNAPPED view in file space (`sortView`: position grid radius/512, direction grid 1/1024): every camera inside one cell gives the identical order, so the cache cannot change what a render
  produces, and sliders (size, opacity, crop, color) never sort. The order lives in a per-cloud GPU buffer remembered by its key; `Splat blending: Automatic` sorts for export and still preview and uses order-independent weighted blending (draft, no sort) only while playing
  at a reduced proxy. No Web Worker: the engine has none, headless / export need the order synchronously, and the sort is a few milliseconds. `splatDebug` (lib/splat-render.ts) counts sorts, uploads, pipelines and depth passes for tests.
- **Splat cloud buffers follow the model-3d recipe**: an LRU of at most 3 clouds / 640 MB in storage buffers made with `gpu.createBuffer(..., 'splat-buffer')` (64 bytes per splat + order + SH), destroyed on eviction and when the device was replaced; one pipeline per
  structure (source x sorted/draft x with/without depth) per device, every number in a 26-slot uniform array (rule 24); bind groups cached per (uniform buffer, buffers/textures); render targets are pooled `scratchTexture`s (rgba16float) composited by `gpu.pass`.
- **Splat camera and projection.** Perspective and orthographic are exact (EWA: 2D covariance = J W Sigma W^T J^T plus a 0.3 px low pass, optional Mip-Splatting opacity compensation, eigen axes, quad to K sigma with K = min(3.3, sqrt(2 ln(255 alpha))), maxPix clamp, frustum and
  tiny-splat culling in the vertex shader). Fisheye, panoramic and cylindrical cameras are drawn with a perspective lens (5..120 degrees). The formulas are written out in `lib/splat-math.ts` and tested against projecting samples of the Gaussian and against rendered pixels.
- **Image to Splats makes the cloud in the vertex shader** (instance index -> grid cell -> unprojection through the capture camera -> covariance from the neighboring depths, flat along the surface normal), with no readback and no sort: the draw ORDER is an
  occlusion-compatible traversal of the grid (McMillan, `pictureOrder`: rows outer, columns inner, each from the outside toward the epipole, the new camera's center projected into the picture, direction reversed when the camera is behind the picture plane). Exact for a single-layer
  depth picture, so video frames and 3D-node renders work at full speed with premultiplied over-blending and no depth buffer. Depth encodings: brightness (near white / near black, between Near and Far distances) or the 3D family's Depth output (`rgba16float`, r = distance
  along the capture ray in scene units, a = hit mask; wire the SAME 3D Camera into Capture camera). Without a Depth input the depth is a labeled guess (flat card, brightness, center bulge).

- **Depth conventions live in `lib/depth.ts`.** Picture depth (a depth map): r = g = b = d in 0..1, WHITE = NEAR, alpha 1; read by Image to Splats (default "White = near"), Depth Slice, Defocus (focus depth on the same scale) and Image to 3D relief, written by Depth from Image (`depth-estimate`, rgba16float). Scene depth (the 3D family's `depth` output, previous rule): distance in scene units + hit alpha. `pictureToScene` / `sceneToPicture` and the WGSL `DEPTH_WGSL` convert with a near and a far distance (picture 1 = near units, picture 0 = far units); the Depth Remap node (`depth-convert`) exposes them. A new depth producer or consumer uses these, it does not invent a third convention.
- **AI Depth = a process node with an optional model, one seam, 16 bit.** `depth-ai` (src/engine/nodes/layers) is a process node (stand-in `preview` = the shared Depth from Image estimate in `lib/depth-heuristic.ts`, `required: 'once-run'`, never `auto`). The engine has no model and no network: the job asks `getDepthAiService()` (`lib/depth-ai-bridge.ts`), which the app installs at start (`src/io/depth-ai.ts`: one onnxruntime-web session, WebGPU with a CPU fallback, serialised, released when idle or on device loss) and the command line and tests do not (a test injects a fake). The model file lives in `src/io/models.ts` (catalog `src/io/model-catalogue.ts`: pinned URL, size, SHA-256, license; IndexedDB; downloaded only by a user's button). The runtime files are copied to `ort/` by `vite-plugins/ort-files.ts` and imported by URL on first use, so they cost nothing until then. The model's output is relative, so the job aligns each frame to the previous one by robust least squares on the unchanged pixels and maps the clip with one range (`lib/depth-ai-math.ts`); the result is ONE `u16` array (`store.array`: 16 bit, because the sequence store encodes 8-bit pictures) at the model's output size, enlarged on the GPU when shown. Display params (levels, invert, Edge detail) are outside the process signature. Fine detail comes from two places, neither a new model: **Edge detail** at serve time (a joint bilateral enlarge guided by the picture, with samples on the model's own soft edge ramps trusted less; it only averages depth values, so no picture texture can enter the depth), and **Detail = tiles** in the job (`lib/depth-ai-tiles.ts`: the model also runs on 2 x 2 or 3 x 3 overlapping parts at full model size; each is fitted to the whole-picture result by a least-squares scale and offset, the slow part of what still differs is removed with a wide blur so only the tile's fine detail remains, and tiles are cross-faded; the stored map is then 1.6 or 2.4 times larger per side). Standard detail adds nothing to the signature, so older results stay valid.
- **Face Tracker = a normal (per frame) render node with a small SHIPPED model, one seam.** `detect-faces` (nodes/track) shrinks the picture on the GPU to about 512 px on the long side (multiples of 32), reads it back, and asks `getFaceDetectService()` (`lib/face-detect-bridge.ts`), which the app installs at start (`src/io/face-detect.ts`: one onnxruntime-web WASM session on the CPU, serialised, released when idle; it reuses the `ort/` files AI Depth loads) and the command line does not (no service = no faces, and the summary says so; tests inject a fake). The model is YuNet from the OpenCV Zoo (MIT), the dynamic-size `face_detection_yunet_2026may.onnx` (230 KB, SHA-256 in the bridge, checked on load) shipped in `public/models/` so it is in the web build and the desktop app. Pure preparing / decoding / NMS (`lib/face-detect-math.ts`: input BGR 0..255 NCHW, cls/obj/bbox/kps per stride 8/16/32, score = sqrt(cls * obj)) is unit tested. Output `regions` = faces (`label: 'face'`, ids = left-to-right index, `points` = 5 landmarks in the order documented on `Region`); `mask` (soft oval per face from box + eye tilt) and `preview` (picture with boxes and the five dots, the node's `previewOutput`, so viewing the node shows it works) are `optionalOutputs`. Region nodes carry `points` along: Track smooths them with the box, Transform Regions moves them with Move by and leaves them when the box only grows. No smoothing inside the node (nodes are stateless): use Track. About 20-60 ms per frame on the CPU.
- **Body Pose + 3D Character (camera mocap).** `body-pose` (nodes/track) asks `getBodyPoseService()` (`lib/body-pose-bridge.ts`), installed by the app from `src/io/body-pose.ts`: the pose landmarker from `@mediapipe/tasks-vision` (pinned 1.3.0, Apache-2.0; WASM served from `mediapipe/` by `vite-plugins/mediapipe-files.ts`) with the shipped `public/models/pose_landmarker_full.task` (Apache-2.0, SHA-256 checked on load). No service (command line) = no people, and the node says so. It outputs a `body` wire (`BodyValue` in types.ts: 33 points, world metres in scene axes, picture points, visibility) and the picture with the skeleton drawn. DOCUMENTED EXCEPTION to rule 9: the landmarker runs in VIDEO mode (it tracks from frame to frame) and the Smoothing param keeps a One Euro filter per node path in module memory; both reset when time jumps backwards. Live cameras are not repeatable anyway, and an export renders forward from its first frame, so the only cost is that a scrubbed frame can differ slightly from the same frame reached by playing. `character-3d` (nodes/generate) poses a skinned glTF/VRM (or the built-in mannequin from `lib/character-mannequin.ts`) from people[n]: bones found by `lib/humanoid-bones.ts`, aimed by `lib/character-retarget.ts`, skinned on the CPU (`lib/character-skin.ts`) and drawn through `renderModel`'s `LiveModel` path (its own GPU buffers per character, vertices written right before submit). It is itself stateless: a joint the camera cannot see goes back to rest. With no pose wired it plays the file's own animation clip. Its `face` input (type `face`, from Face Capture) drives face shapes (glTF morph targets, applied on the CPU before skinning: `ParsedModel.morph`), VRM expressions, eye bones and the neck and head (`lib/character-face.ts`); with only a face wired the body stays at rest and the file's animation does not play. The mannequin has a face of its own. See docs/MOCAP.md and docs/CHARACTERS.md.
- **Hand Tracking (finger frame).** `hand-track` (nodes/track) asks `getHandService()` (`lib/hands-bridge.ts`, runtime `src/io/hands.ts`), same shape as Body Pose. Outputs the picture with the hands drawn and a `mask` of the four-fingertip frame (`lib/hands.ts`). There is no `hands` wire yet: finger values and notes will add one.
- **Face Capture + 3D Character (face mocap).** `face-capture` (nodes/track) is the face twin of Body Pose: `getFaceCaptureService()` (`lib/face-capture-bridge.ts`), installed from `src/io/face-capture.ts`, runs the face landmarker of `@mediapipe/tasks-vision` (same package and `mediapipe/` WASM as Body Pose; shipped `public/models/face_landmarker.task`, Apache-2.0, SHA-256 checked on load) with blend shapes and the facial transformation matrix on. It outputs a `face` wire (`FaceValue`: per face 52 expression weights, head quaternion in scene axes, box, 478 mesh points) and the picture with the outline drawn. SAME DOCUMENTED EXCEPTION to rule 9 as Body Pose: VIDEO mode tracking plus a per-node-path One Euro smoother (`createFaceSmoother` in `lib/face-capture.ts`, reusing `OneEuro` from `lib/body-pose.ts`) in module memory, reset when time jumps back. Expression strength is applied after smoothing, so it never feeds the filter. `character-3d` takes the wire on its `face` input. See docs/MOCAP.md.
- **Animal Pose.** `animal-pose` (nodes/track) asks `getAnimalPoseService()` (`lib/animal-pose-bridge.ts`), installed from `src/io/animal-pose.ts`: the shipped `public/models/efficientdet_lite0.tflite` (Apache-2.0, SHA-256 checked, through the same `@mediapipe/tasks-vision` runtime) finds animal boxes, then our own `animal-pose-vits14-int8pc.onnx` (scripts/animal-pose/, onnxruntime-web, crop and decode mirror train.py in `lib/animal-pose.ts`) gives 17 points per animal. It outputs `regions` (one Region per animal, `points` = the 17 in AP-10K order, optional `pointScores`) so every region node works with it, and the picture with the skeleton. No service (command line) = no animals. SAME DOCUMENTED EXCEPTION to rule 9 as Body Pose: a One Euro smoother per node path in module memory (`createAnimalSmoother`), reset when time jumps back. See docs/MOCAP.md.
- **A person who acts.** `action-sequence` (nodes/generate, `lib/action-sequence.ts`) turns a text list ("0 walk", "12 kneel-down") into a `body`, from the time alone. Its walk plants each foot by two-bone reaching (`lib/body-bones.ts`), so with a `motion` the feet do not slide: it reads `MotionValue.dist` (set by Follow Path) or adds up pulled positions. Poses are blended bone by bone (lengths stay) and put on the ground by posing the mannequin (`lib/body-ground.ts`). `BodyPerson.hipsShift` (with `hipsLift`) moves the whole character. `character-3d` takes `parts` (3D Models named after bones, modeled on the standing 1.75 m figure with arms hanging; `lib/body-parts.ts`: each rides its bone by its matrix only) and has a `bone` motion output. Its "Face the way ahead" (absent = off) turns a posed character to face a Motion's heading. make_scene's `person` part builds all of this (`src/mcp/scene-person.ts`).
- **3D Animal.** `animal-3d` (nodes/generate) takes the `animal` wire of Animal Pose (`AnimalValue`) and poses a built-in skinned cat or dog (`lib/animal-mannequin.ts`) as a side-view puppet (`lib/animal-retarget.ts`), drawn like the 3D Character through `renderModel`'s `LiveModel` path. It is stateless; unwired, it walks a whole number of steps per project loop from `time.phase`. Outputs `image` and `model`. See docs/MOCAP.md.
- **Person Mask (live person cut-out).** `person-mask` (nodes/mask) asks `getPersonMaskService()` (`lib/person-mask-bridge.ts`), installed from `src/io/person-mask.ts`: the image segmenter of `@mediapipe/tasks-vision` (same package and `mediapipe/` WASM as Body Pose) with the shipped `public/models/selfie_segmenter.tflite` (Apache-2.0, SHA-256 checked on load), or, with Quality = Better, `selfie_multiclass_256x256.tflite` (Apache-2.0, 16 MB, six confidence masks: person = 1 - background). Each quality has its own segmenter in the runtime and is fetched only when asked for. While Better loads for the first time a preview shows Fast and calls `ctx.provisional` (the engine asks again); `final` quality waits for Better; a failed load shows Fast with a note in preview and throws in an export. The picture is shrunk on the GPU to 256 px, read back, segmented, and the 0..1 person mask is enlarged and snapped to the picture's edges with `guidedSmooth` (as AI Mask does). It outputs `mask` and an optional `cutout` picture (the preview). No service (command line) = an empty mask, and the node says so. SAME DOCUMENTED EXCEPTION to rule 9 as Body Pose: the segmenter runs in VIDEO mode with rising timestamps held in the runtime; the node itself keeps no state and the model has no smoothing of its own, so a frame is a function of that frame (small differences between a scrubbed frame and a played one can occur).
- **Codec Datamosh = a process node around a real codec, one seam.** `datamosh-real` (src/engine/nodes/filter) is a process node (stand-in `last`: pass-through until it has run, then the last result also while stale; `required: 'always'`, never `auto`). A decoded frame depends on every chunk the decoder got before it, so there is no per-frame render: the job pulls every frame (at most "Longest side" large, via `proxy`), reads it back, encodes it, rewrites the chunk list, decodes it and stages ONE sequence (`frames`, WebP); `render` serves it (enlarged back to the size it replaces) and never evaluates its lazy input. The engine has no codec: the job asks `getDatamoshService()` (`lib/datamosh-bridge.ts`), which the app installs at start (`src/io/datamosh-codec.ts`: WebCodecs `VideoEncoder` / `VideoDecoder`) and the command line and tests do not (a test injects a fake delta codec, `io/datamosh-node.test.ts`). WHAT is encoded and fed is pure and lives in `lib/datamosh-plan.ts`: cut detection (mean brightness difference of 16 x 16 signatures of the frames already read), `encodeSteps` (a key frame only on frame 0, every "Key frame every" frames, and where one is to be removed: there the frame is encoded twice, as a key frame that is never fed and as a delta of itself, so the frame count stays exact) and `decodePlan` (never a delta before the first key, a dropped chunk is never fed, bloom repeats replace the frames after them, a kept key frame always survives). Codec choice: H.264 Baseline in Annex B, software encoder and software decoder preferred; its `frame_num` / `pic_order_cnt_lsb` are rewritten to count evenly in feed order (`io/h264-renumber.ts`, pure), because a decoder that sees a gap or a repeat drops pictures or stops. Fallback VP9 with `scalabilityMode: 'L1T2'`: plain VP9 (and AV1, VP8) delta frames depend on entropy statistics of earlier frames and their decoders stop or give noise when a frame is missing; with temporal layers Chromium encodes error-resilient and the damaged stream decodes, at the price that every other frame is a `leaf` no frame is predicted from (a bloom never starts on one). Every candidate is tried on an 8-frame damaged stream before it is chosen (`probeCandidate`), and a decoder that still gives up mid-stream throws `DatamoshRefused`, on which the job renders again with the next codec.
- **AI Mask = taps in, mask out, one job.** `ai-mask` (src/engine/nodes/mask) cuts out the thing the user taps: SlimSAM-77 (Segment Anything, Apache-2.0), two ONNX files (a picture encoder and a prompt-encoder + mask decoder), two catalogue entries, fetched only on the user's Download. The engine has no model: the node asks `getAiMaskService()` (`lib/ai-mask-bridge.ts`; the app installs `src/io/ai-mask-ai.ts`, WebGPU with a CPU fallback; the command line and tests do not, the tests install a fake). The taps are the `points` param (`[{ x, y, keep, frame? }]`, 0..1, x right, y down); the viewer writes them (`AiMaskOverlay.tsx`, mounted only while the node is selected: a quick tap adds, Alt or right click adds the other kind, a tap on a dot deletes it, one undo step each; a drag still pans). A still is LIVE in `render`: the runtime keeps the picture's embedding (keyed by its pixels), so a tap only runs the small decoder. A clip is a process node (stand-in `preview`, `required: 'never'`, never `auto`): "Track subject through clip" decodes each frame that has taps and walks forwards and backwards (`planTracking`, nearest seed wins), asking each next frame with hints from the previous cutout (`buildPrompts`: a few well-inside points by distance transform, the user's keeps still near it, the user's removes outside it); a vanished subject (`isGone`) stops that walk and the frames stay empty (`meta.lost`, `meta.note`). Masks are stored as bytes at a work size (long side 512) and enlarged on the GPU with the picture as the edge guide. Without the model the node errors with a plain sentence: there is no hidden fallback to another algorithm. The default viewer output is `preview` (the picture with the cutout tinted, only rendered when used); `mask` is the wired output. All index, crop and prompt arithmetic is pure (`lib/ai-mask-math.ts`). Assumptions about the export's tensor names and shapes are listed at the top of `src/io/ai-mask-ai.ts`.
- **AI Style Transfer = a process node that stores only the network's picture.** `style-transfer-ai` (src/engine/nodes/filter) is a process node like Codec Datamosh (stand-in `last`, `required: 'always'`, never `auto`, both inputs `lazy`). The model is AdaIN in two fixed-size ONNX files (encoder: 1x3x512x512 RGB planar 0..1 in, 1x512x64x64 out; decoder the reverse, output clamped by us), two catalogue entries, fetched only on the user's Download. The engine has no model: the job asks `getStyleAiService()` (`lib/style-ai-bridge.ts`; the app installs `src/io/style-ai.ts`, two onnxruntime-web sessions on WebGPU with a CPU fallback at creation AND on a failed run; the command line and tests do not). Everything between the two networks is ours and pure (`lib/style-ai-math.ts`): overlapping 512 tiles with a mirrored fill for a smaller side, per-channel statistics over the whole picture, `adainMix` (blend the whitened contents by `shape`, give them statistics between A's and B's by `lead`), cross-faded joins, temporal blend. Progress is a plain function of the frame (`styleProgress`), only frames strictly between A and B are painted (`stylePlan`), and the timing is stored in the result's meta so a stale result plays with the timing it was made with. `render` shows the stored painting over the live pictures by `styleMix` (0 at both ends, so the ends are exactly A and B); *Painting* and *Ends fade* are therefore not in the signature, and with the painting alone on screen A and B are not pulled. **Looks**: the node's *Look* is a set of five numbers (`STYLE_LOOKS` in `lib/style-ai-swap.ts`: material, pieces, push, passes, crawl). *Painterly* is the AdaIN-only staging above. *Material* and *Hallucination* add **style swap** (Chen & Schmidt 2016) between the same two networks: every feature cell of the content is replaced by the most similar cell of the material picture (cosine similarity of the features at mean 0 / spread 1, compared in a 32-dimensional projection on the material's principal directions, `matchBasis` / `describeCells` / `matchCells` / `swapCells`; *Piece size* lets a cell continue its neighbour's piece), more *Passes* feed the painting back through both networks (`paintStyleFrame`, a fractional pass count is a blend so it can ramp over a transition), and *Crawl* adds a travelling preference over the material's cells that turns in whole cycles per project (`crawlField`, `crawlCycles`) so the pieces wander and a loop still closes. *Texture size* encodes the material at half or double size. The material is B (`'pair'`), or the optional lazy **Style** input (`'style'`: A and B are both repainted with it in the middle), or, with *Driven by: Held* or nothing wired to B, the node repaints A on every frame (`'hold'`, `styleProgress` is then 0.5 everywhere and the serve path shows the painting over A by *Painting*). `styleRecipe(t, mode, look)` is the staging for all three. **Old projects**: `look` has `absent: 'painterly'` (`ParamBase.absent`: the value for a node that has no value stored for a param, i.e. one saved before the param existed; `coerceParam` and the inspector use it), and a Painterly pair transition at texture 1 keeps the exact signature string the node had before looks, so results stored then stay `done`.
- **Depth from Image = fixed-range cues, one frozen measurement.** Every cue maps a FIXED range to 0..1 (nothing is normalized by the frame's min / max), so video cannot flicker. The only per-picture analyses are memoised pure functions keyed by (node id, `inputSignature`, moment, settings), like automatic white balance: the subject color models (`lib/mask-subject-gpu.ts`: `analyseSubject` reads one 128 px thumbnail, `subjectScore` is pure GPU and is the same code Subject Mask runs) and, with *Stabilize*, the depth range. A still picture is analyzed once and cached by the engine; a moving one is analyzed at *Analyze at* and scored on the GPU every frame, with no readback in the per-frame path (a test counts `gpu.read` calls).
- **Edge-aware work at reduced size.** The depth is computed at a quarter / half / full of the picture (`quality`), smoothed with a separable cross-bilateral filter guided by the work-size picture compared in a square-root (perceptual) space so dark edges count, and enlarged with a 3x3 joint-bilateral upsample against the full-size picture. Feature averages (`blurDown`) are made at a reduced size in rgba16float (an rgba8 intermediate would quantise small ratios). A node whose inputs share a name with a param (here `subject`) must rename the input: the registry refuses a name that is both.

- **Game assets (sprite sheets, tiles, shared palettes).** Sprite Sheet is a footage-like source: it slices a sheet once (the analysis is memoised by sheet identity and slicing settings, never per frame; wired sheets are keyed by `ctx.inputSignature`) and reads the clock only when it has more than one cell to play (`as: items` reads the batch item instead and stays static). Pure slicing, ordering, timeline and metadata reading live in `lib/sprite-sheet.ts`; sheet assembly (layout, trim, shelf packing, extrude, power of two, pages, bleed) in `io/spritesheet-pack.ts`, the metadata writers in `io/spritesheet-meta.ts`, the "For" presets in `io/spritesheet-presets.ts`, the Output params in `io/spritesheet-params.ts` (read by the app exporter and the CLI alike), and the straight-alpha PNG writer (the canvas path is premultiplied and loses the color under alpha 0) in `io/png-encode.ts`. A RENDER cannot read other batch items, but a process job can: `ProcessCtx.pull(input, { item })` evaluates the wired chain for any item, so a palette over a whole set is a process job (`batch-palette`: its own file list, sampled clip frames, and / or "Every batch item" = the wired chain for every item, effects included; at most 1200 pictures). A render-time `ctx.pull({ item })` is deliberately NOT offered: the node cache key would have to contain every item. `batchCount` is the largest of every `assets` list and every `NodeDef.batchSize(params)` (pure, params only, null = none): Sprite Sheet "Batch items" sets the batch size itself (grid columns x rows or the metadata's frames, after the Animation / Frames / Order selection, times the number of sheet files; item = sheet x cells + cell). Grids by cell size and gap detection need the picture, which a params-only function cannot read: the visible number `Items per sheet` carries the count there (0 = unknown, the batch then comes from the file lists, the `Count` output says how many cells were found). `itemDependent` also counts a node whose `batchSize` is above 1. Pixel look nodes (Pixel Outline, Pixel Cleanup, Drop Shadow, Palette Lock, Make Tileable) wrap their work in `withArtGrid` and use integer texel math (`textureLoad`), so results are exact and cell-aligned. Number outputs that need a readback (Palette Lock `offPalette`, `colors`) are `optionalOutputs` read from a point-sampled copy of at most 128 pixels, or exactly in report mode, and only when wired. Autotile tables and the WGSL that composes a tile from five pieces are in `lib/autotile.ts` (Autotile and Tilemap share them).

- **Group nodes (macros) are flattened, never evaluated** (`engine/group.ts`). A group is a node of type `group` whose params hold a sub-graph (`GroupData`: `kind` 'group' | 'repeat',
  `nodes`, `edges`, `inputs` / `outputs` (`GroupPort`: id, name, socket type), `exposed`, title / color / icon / description). Inner wires reach the group's ports through two pseudo nodes:
  a wire FROM `@in` port X is "what arrives on input X", a wire TO `@out` port Y is "what output Y gives". Keeping them as ordinary wires keeps the order of `multi` inputs exact.
  `flattenGraph(graph, { opaque, counts })` (pure, memoised per document object and options) turns the document into a plain graph: inner ids become PATHS (`groupId/innerId`; nested
  `outer/inner/node`), exposed values are written into the inner params, a wire into an exposed socket is re-targeted to the inner param, a bypassed group passes its first input of each
  output's type through. `Engine.evaluate` flattens a document that has a group at its top level (one check per top-level node otherwise, no allocation) and resolves `EvalRequest.node`
  through it, so a group id evaluates the group's first (or the requested) output and a path id evaluates an inner node. Consequences, all tested in `__tests__/groups.test.ts`: a group boundary
  adds no node, no pass, no copy and no cache miss (same renders as the flat graph; cache keys never contain node ids); `EvalResult.timings` and `errors` use flat ids (paths), and an error
  inside is ALSO reported on the group and every group around it (`Inside: ...`); `ctx.nodeId` is the node's LOCAL id (the last path segment), so grouping never changes a seed and so a look
  (two copies of one group share seeds); masks, the art grid, lazy inputs and `ctx.pull` options work unchanged because they work on the flat graph. Nesting is capped at `GROUP_MAX_DEPTH` (8);
  deeper groups are kept as one node that says why, and a wiring loop between groups (only possible in a damaged file) is reported, not followed. Everything that takes a node id in the engine
  and the process layer (`processStatus`, `processSignature`, `signatureOf`, `ProcessRuntime.run`, `withProcessResult`) accepts a path. A group's ports and params come from its own params:
  use `defOf(registry, node)` instead of `registry.get(node.type)` wherever a node's sockets matter (the registered `group` definition is only a placeholder). Exposed params carry a JSON
  snapshot of the inner param's definition, so a group's definition needs no registry and a saved group describes itself. Audio and MIDI nodes cannot go in a group (the stream graph is
  compiled from the top level; `groupProblem` refuses them, and Output nodes, with a message).
- **Repeat groups** (`kind: 'repeat'`) are unrolled by the flattening: pass i of N gets ids `repeatId/~i/innerId`. The carried input (`GroupPort.loop`, else the first image input) of pass i > 0
  is the first image output of pass i - 1 (`mode: 'chain'`, out = f(f(f(x)))); in `mode: 'accumulate'` every pass gets the ORIGINAL input and the passes are merged in order by real Merge
  nodes (`repeatId/~acc<i>`, blend = the group's `blend`, opacity = `opacity`, a wired opacity reaches every Merge), first pass at the bottom. An `iteration` node inside gets its pass written
  into its hidden `iter` param (outputs index, fraction 0..1, count), so every pass has its own cache entries and an edit that leaves early passes unchanged re-renders only the later ones;
  static inputs stay cached. Cost is exactly N x the inside (no hidden passes). `count` (default 4, softMax 16, hard cap `REPEAT_MAX` 64) may be wired: the engine evaluates the count source
  first, then unrolls that many passes (a wired value above the cap is clamped and reported on the group); an animated count unrolls per frame (the flattening is memoised per count). The plain
  path `repeatId/innerId` resolves to the last pass (viewer, errors). Known limit: a process node downstream of a Repeat whose count is wired compares its signature against the unexpanded
  Repeat node (it is stable, but not the same string as with a fixed count).
- **Loop Groups** (`kind: 'loop'`) give a whole chain a loop of its own, for any socket type. They flatten like a plain group, then each output
  with a source gets one internal node `loopId/~loop:<port>` (`own-loop`, hidden, `retypeBy` its `type`) that pulls its input the way the Repeat
  node does (`pull` with `seconds`, `duration`, `loop`; shared maths in `lib/own-loop.ts`), so the inside AND what is wired into the group run on
  that loop. Settings: `loopSeconds` (4; made in the UI: half the project's loop), `loopSpeed`, `loopRun`, `loopStart`, `loopHold` (see "Repeat / Loop Group timing"); wires into them become
  real wires to that node. `audio` and `midi` outputs get no `own-loop` node: the audio engine loops them ("Sound through groups" below). An inner
  node viewed in the open group is on project time. Bypass is the plain group's; a bake stores the project's frames only. An older build reads it as a plain group.
- **Sound through groups** (`audio/loop-doc.ts`). The audio graph has no groups, and sound nodes cannot be inside one (`groupProblem`); a group only
  carries a sound or MIDI wire from an input to an output. `soundDoc(doc)` resolves those wires to their real source before the runner and every
  helper that reads the audio graph (`hasExportAudio`, `hasAudioOutput`, `signalTapIds`, `audioAssetIds`); it returns the SAME object when no sound
  leaves a group. Plain and Repeat groups pass through. A Loop Group treats the sound as data: per output an internal `sound-loop` node
  (`<group path>/~loop:<port>`, 5 ms fade out and in around each restart, releases held notes) fed by clones of everything upstream
  (`<that id>/<node id>`, seeded like the original) that read the loop's clock (`io.time.seconds/sample/loop/duration/loopSeconds`), so the same
  source also wired directly keeps the project's time. The restarts are the pictures' (`repeatTime`, `restartSeconds`, all four settings and
  `loopHold`; wired settings use the stored value). Sound keeps its own speed and pitch: between two restarts it runs at 1x from the position
  `(time since the restart)`, so with Speed other than 1 and a Start at, it begins `start / speed` seconds in. The runner cuts its block on the
  restart sample (and, for loops, on the project's end). Nested loops run the inner clock in the outer's time. Live sources (microphone, cameras,
  phone, screen, web page, MIDI keyboard and device: kernel `liveInput` / `liveMidi`) are not cloned and pass through unlooped; a chain that mixes
  both loops the rest (a mixer of a file and a microphone is cloned, its microphone wire comes from the one microphone, and the loop's fade covers
  the mix). Free-running generators (Oscillator, a synth played live) do not restart, only fade. The host addresses nodes by their own ids: meters,
  drawings (`setPath`) and recording (the Audio Timeline keeps running as itself) reach them.
- **Loops inside loops** (`lib/fit-loops.ts`, shown by `LoopFitLine` on a Repeat, a Loop Group and Project settings). The nearest own loops
  upstream of a Repeat, inside and wired into a Loop Group, or feeding the project's outputs (every dead end when no output is wired) are collected;
  the walk stops at each one (it answers for its own inside) and goes through plain groups. Keep running and bypassed loops are not counted, a wired
  length / speed / Keep running / Hold loop length is reported as unknown. The answer is the least common multiple of the real restart periods, as
  exact fractions of hundredths, turned into the outer Loop length (divided by its speed when it holds its length), and offered only within the
  field's range (3600 s; the project's Loop field 600 s). Computed for the open panel only, memoised per document.
- **Bake a group (cache region).** A group's process (`groupDefOf(...).process`, title Bake, stand-in `bypass`, `required: 'never'`) renders every frame of its OUTPUTS live
  (`ProcessCtx.pullOutput`, which evaluates the node's own output with its result handle cleared) and stores pictures and masks as sequences (`out:<port>`, lossless) and numbers / colors as one
  JSON array. Its signature is `Engine.groupSignature`: the structure of what feeds each output in the fully expanded document (inner nodes and params, exposed values, outer inputs, project,
  frame size), so any change inside or before it makes it stale and baking another group before it does not. Done (and made for this frame size and batch item), the group is kept as ONE node
  by the flattening (`opaque`) and serves the store: nothing inside or before it is evaluated. Stale, missing or not baked, it is evaluated live; it never re-bakes by itself. A group inside a
  Repeat pass is never served from a bake. "Bake selection" (Ctrl+Shift+B) groups the selection and bakes the group; a selected group or Cache / Bake node is baked as it is, and Cache / Bake
  nodes keep working exactly as before.
- **A copy never shares a stored result.** Duplicate, paste, a saved node and an imported file strip the result handle of the node and of everything inside it (`withoutProcessResults`): the
  stored data is owned by the original node (`bake:<project>:<node id or path>`). Stored data no node references any more is removed when a project is LOADED
  (`processes.prune(id, graph, { unreferenced: true })`), never right after a delete, so undo can bring a node back with its result.
- **Make it a node** (`engine/make-node.ts`, sheet `ui/dialogs/MakeNodeDialog.tsx`, `Editor.makeNode`): selection toolbar / context menu -> one pure step (one undo): `makeGroup` (ports from the wires that cross the selection) + the chosen settings exposed under their names + `color` (a category: its drawer and stripe), `icon` (one of `GROUP_ICONS`, a subset of the UI icon set), `guide` (`{ does, steps }`, at most `GROUP_GUIDE_STEPS` = 4 steps; `groupDefOf` turns it into the node's `guide`, `does` is also the description) and per-setting `GroupExposed.advanced` (the setting carries `advanced: true` in the group's definition, so it sits behind the node's "Advanced settings" box like a built-in node's). Pre-tick rule (`settingChoices`): a setting is ticked when its stored value differs from its default (deep compare) and it is not driven by a wire (the wire would win over a value on the node) and it is not an "Only affect" channel switch; names are the setting's label, "<node> <setting>" on a clash, then a number. All words are cut to `GROUP_TEXT_MAX` and checked by `cleanGroupParams` (saving and `parseNodePresetFile`): unknown icon / category dropped (own keys only: `in CATEGORIES` accepts `__proto__`), guide trimmed, labels capped. Old groups and `.rsmps-node.json` files without the new fields load unchanged. A group is still not registered through `Registry.register`, so a made node does NOT get the kernel's "Only affect" section; its inner picture effects have it and can be ticked into the node. The four "Build your own" templates (`io/templates-made.ts`: RGB split, VHS tear, Block glitch, Scan jitter) are made nodes stored as data; `templates-made.test.ts` checks every stored setting against the real node's setting (type and range) and that each shows its effect at frame 0.
- **Saved group nodes are data only** (`io/node-presets.ts`, `io.nodePresets`): a `.rsmps-node.json` file is `{ schema: 'rsmps/node', version: 1, name, category, keywords, description, group }`,
  at most 2 MB, every node type inside must exist, nesting within the cap; nothing in it is run as code. Adding one makes an editable copy, never a live link.

- **External programs are a Host service, never engine code** (Splat from Video; `Host.splatTrain`, `SplatTrainHost` in types.ts). A process that needs a program on the user's
  computer asks the host for a narrow, typed service (here: `status()` and `train({ settings, frameCount, frame(i), signal, onProgress })`); the desktop app implements it over
  `/__rsmps/splat-train` (client `io/splat-train.ts`, main-process module `desktop/addons/splat-train.mjs`), the web build and the CLI leave it undefined and the node says so
  (`requires: ['desktop']`, the new `'desktop'` capability). Settings are fixed choices; the main process builds every argument array itself, never runs a shell, keeps every path
  inside the job folder, kills the whole process tree on cancel and deletes the work folder when the result was read. The add-ons the service needs are found through the add-on
  manager only (pinned, hash-checked, user-installed or user-located); a node never downloads anything.
- **Reconstructed scenes are stored in the tool's frame.** COLMAP's world is right-handed with no gravity; this tool's world is y-up and the mirror convention (`cameraBasis`:
  right x up = forward). `lib/colmap.ts` maps one onto the other with M = Ry(heading) F Q (Q: estimated up -> +y, from the cameras' right axes; F = diag(1, 1, -1); det M = -1),
  moves the splats with it (`transformCloud`: covariances through M R with one axis flipped, degree-1 SH as a direction) and writes them with `comment up +y`. The solved cameras
  become a camera path in the same frame (`PathKey`: position + the proper rotation [right, up, forward]); a node's Camera output carries them through the node's own object
  transform (`cameraThroughXform` in `lib/splat-scene.ts`), so wiring it back into the node's Camera input shows the original shot. Tested against COLMAP's recorded solve of a
  scene with known cameras (`colmap.test.ts`: no mirror, up within 0.5 degrees, axes within 0.5 degrees).
- **An `assets` param with `batch: false`** is one set used by the node (Splat from Video's photos), not one file per batch item: `batchCount` and `itemDependent` skip it.
- **Splat look defaults follow standard trainers.** "Fade tiny splats" (Mip-Splatting opacity compensation) is OFF by default in Gaussian Splat and Splat from Video: Brush and the
  original 3DGS train without it, and turning it on for their files cost 2.6 dB PSNR on held-out views. Trainers are run with spherical harmonics degree 1 because the renderer
  draws degree 1 only (degree 3 trained and then cut to 1 measured 0.7 dB worse).
- **Per-node structural fast path.** `Engine.staticNodes` (per document OBJECT, a WeakMap) remembers, after every error-free evaluation, which node results were static (no clock, no process state)
  by (node, item, quality, canvas, proxy, lite) -> cache key. A static node found there whose entry is still cached is returned without walking, hashing or looking up anything upstream of it,
  so an animated frame costs O(time-varying nodes + their direct static inputs) instead of O(every upstream node) (500 nodes, 20 animated: 7.2 -> about 4 ms per frame, most of the rest is the animated passes).
  Not used with process nodes in the document, for nodes with optional outputs, or for results that are not cached (bypass, empty); `clear()` and `forgetAll()` (assets changed, device lost) drop it with the cache;
  an edit is a new document object and starts empty. Test: `__tests__/static-walk.test.ts`.
- **Process panels work on full path ids** (`ui/store/processes.ts`): `runProcess / cancelProcess / clearProcess` take the id the scheduler and the engine use (`group/inner`); a component holding a node of the SHOWN level converts it with
  `ed.fullId(levelId)`. `processSelection` maps the shown level's selection to paths and orders them on the flattened document; results are written with `withProcessResult` (one undo step), auto processes and the
  stash for other projects look nodes up by path, and job labels read "Group name › Node" (`processLabel`).
- **Motion sockets: where an object is and how it is turned, on one wire.** Socket type `motion`, value `{ kind: 'motion', pos: [x, y, z], rot: [x, y, z] (degrees, the 3D nodes' Euler
  convention), scale?: number }` (`MotionValue`). It connects only to `motion`. Every node with number params `posX/posY/posZ` and `rotX/rotY/rotZ` (plus `objectScale` if it has
  one) automatically gets ONE input `xform@motion` ("Motion", derived by `paramMotion` in `define.ts`, no per-node declaration) that drives those params together. Precedence per
  component: a wire on the single param wins over a vector bundle wire (`pos@xyz`, `rot@xyz`), which wins over the Motion wire (the kernel applies the Motion wire last and skips
  every component another wire owns, even one carrying nothing). The Physics node has one `motion<N>` output per body and one `drive<N>` input per body moved by wires.
- **Advanced settings.** A param with `advanced: true` (or `group: 'Advanced'`) shows in the inspector only when the node's "Advanced settings" box is ticked (`NodeInstance.showAdvanced`, saved with the project, undone like any node edit, off by default); a hidden setting keeps its stored value and works as before, and a wired or pinned one is always shown. The box's label counts the advanced settings that are not at their default. Helpers: `isAdvancedParam`, `hasAdvanced`, `changedAdvanced`, `markAdvanced` in `lib/advanced.ts`; a set shared by several nodes is tagged where it is defined, and `markAdvanced` flags a few of its settings for one node only. `snapshotParamDef` keeps the flag for exposed group settings. Keep a node's main list to about 6 to 10 settings (what or which, size, colour, the main amount, the main animation) and never hide a setting whose default visibly changes or crops the result in a way a newcomer would want to undo (Pixel Reveal's old 6% Margin shrank the picture from behind the box): give it a neutral default (with `absent` for old projects) or keep it in the main list. Never hide a setting the node's guide steps tell the user to set or one in `defaultPins`; `lib/advanced.test.ts` checks both for the nodes that used to have 15 or more settings. **New single-purpose nodes normally need no advanced settings at all** (the owner's rule): give each node one job, split extra jobs into their own node, and use the box only where a node really has rarely needed fine controls.
- **Sockets that hide while unused.** `InputDef.visibleIf` / `OutputDef.visibleIf` (params -> boolean) hide a socket row on the node body until a wire is on it (the wire stays
  and works); `NodeDef.portLabel` gives a row a settings-dependent label, `NodeDef.previewOutput` is the output shown when the node is viewed without naming one, and
  `NodeDef.defaultPins` the settings shown on the node body before the user pins any (`[]` = a bare node).
- **Vector sockets: three numbers on one wire.** Socket type `vector`, value a plain `[x, y, z]` triple (`VectorValue`; always three, 2D uses read x and y; no unit of its
  own: the socket it arrives at gives it meaning). A plain array of three is a vector and of four a colour (`checkOutputs`). It connects only to `vector` (no implicit
  number <-> vector conversion: Combine XYZ / Separate XYZ are the visible converters). Nodes in `nodes/math`: Vector, Combine XYZ, Separate XYZ, Vector Math; Smooth and
  Delay Value take a vector next to their number.
  **Bundled param sockets are derived, never declared.** `paramBundles(def)` in `define.ts` is the ONE place: number params `<stem>X` and `<stem>Y`, optionally `<stem>Z`
  (capital axis letter after a lower-case letter or digit: `posX`, `rotY`, `cropSizeZ`), or bare `x` / `y` (/ `z`), make one input port `<stem>@xyz` (`@xyz` for the bare
  names; the same suffix for two and three members, so a node that gains a Z later keeps its wires). `@` never appears in a param or input name (a registry-wide test
  checks it), so the port cannot collide. Its label is what the member labels share without the axis letter ("Move X/Y/Z" -> "Move"), else the stem in words. So naming
  a new node's params `fooX` / `fooY` / `fooZ` is all it takes; `paramSocketType`, `paramSocketPorts`, `paramBundle` and `isInputPort` are what the engine, `inputType` /
  `validateGraph`, the group code and every socket list of the UI use. A `vec2` param takes a vector wire on its own port (x, y).
  Rules: the engine splits a bundle wire into its members BEFORE params are resolved, so each member is then an ordinary wired number (min / max, `integer`, `px` conversion
  exactly as a number wire) and `render` sees plain numbers in `ctx.params`, nodes are untouched; a member that has a wire of its own keeps it (that wire wins for that
  component, even while it carries nothing); a two-member bundle ignores z; `ctx.inputVaries(member)` is true when the bundle varies; cache keys need nothing new (they are
  built from the resolved params). A wired vec2 is held to the param's min / max. Not done: bundles are not exposed on a group node as one socket (expose the members, or
  give the group a `vector` input port and wire it to the inner bundle).
  UI: an unused bundle takes no room on a node. Its row (one socket, "Move XYZ") appears right above its first member while it is wired, when the node shows all its rows,
  and on every node while a vector wire is being placed by tapping (touch). Dropping a vector wire on a node body offers the bundles in the socket picker. The inspector
  shows one slim row per bundle above its members (a drop target like every wireable row); members driven by the bundle read "from <node>". Test: `__tests__/vector-sockets.test.ts`,
  `ui/lib/bundle-sockets.test.ts`.
- **The Visitor wire: everything a web page visitor does, on one wire.** Socket type `visitor`, value `{ kind: 'visitor', numbers }`
  (Page Input's `visitor` output; the keys are `VISITOR_NUMBERS` in `lib/visitor.ts`). No conversion to or from any other kind. A node
  that follows the visitor declares an input `visitor` of that type and `NodeDef.visitor`: setting or number input -> key of
  `numbers`, or `{ is: value }` for a fixed value while the wire carries something (`drive` off). The kernel fills them in as ordinary
  wired numbers: a wire of the setting's own (or on a vector bundle that holds it) wins, a wired but empty Visitor changes nothing, and
  the Visitor wire itself is not part of the node's cache key (the values it gives are). `ctx.pull` and `ctx.inputVaries` of a filled
  number input answer as if a number wire were there. `aim` and `aimPress` are Pointer X and Press, but 0 while Moves is Drive or Fall
  and steer. The UI shows these settings "from <node>" and gives them no row on the node while only this wire drives them
  (`paramVisitor`); `lib/visitor-setup.ts` is the one-step "Follow the visitor".
- **The Projects wire: a website's projects written once.** Socket type `projects`, value `{ kind: 'projects', items }` (the
  `projects` output of Project List): pure data, so its signature is its content. No conversion to or from any other kind. A node that
  takes it declares an input `list` of type `projects` (the port is `list` everywhere: "projects" is already a setting of two nodes)
  and `NodeDef.projects`, which turns the items into settings. While the wire carries a list those settings replace the node's own;
  keys left out keep the node's value, a setting's own wire wins, and a list without any picture touches no picture setting. The
  resolved settings are in the cache key, the wire is not. Settings the list gives are `hideWhenWired: 'list'`. Code that reads a graph
  without running it (site builder, live export, page previews) first calls `inlineProjects` (`lib/project-list-inline.ts`), which
  writes the same settings onto the nodes, puts the projects into each Page's Sections block, gives the Page all pictures through a
  Media Switcher on Stills, and removes the list and its wires. `lib/projects-setup.ts` is the one-step "Make a project list".
- **The Parts wire: a big node's settings in small nodes.** Socket type `part`, value `{ kind: 'part', of, part, values }`: pure data.
  `definePart(target, spec)` (`lib/part.ts`) makes a node whose params are the target's own ParamDef objects (a part whose settings are
  all advanced shows them as ordinary), with no inputs, one output `part` and `NodeDef.partOf`. The target declares `parts:
  partsInput()` (`lib/part-port.ts`, several wires) and keeps every setting, so saved projects are as before. The kernel merges the
  wired values after the Projects wire (`lib/part-merge.ts`): own wire of the setting > part (later wire wins) > project list > stored
  value. `NodeDef.partValues` lets a target add parts up into numbered slots. A part for another node type gives nothing: connecting
  it is refused, a loaded one is named in the node's note. `inlineParts` (`lib/part-inline.ts`, always after `inlineProjects`:
  `inlineGraph`) writes parts without incoming wires into the target and removes them; wired ones stay live, except into a Page.
  A setting a part holds has no row on the target while at its usual value or while such a part is wired (`hiddenByPart`).
  A part of a node whose settings have conditions on other ones gives `context` (what the target is taken to be set to inside the
  part), and may give `defaults` (another usual value, so adding it shows something), `sets` (set on the target when the part is
  added, never by "Split into parts") and `when` (the target settings under which it is offered and its settings leave the target:
  the Page's parts, only for Layout Live; Message Form, only for an About me page). A part that is one of several numbered items gives
  `slots` instead of `keys` (Room Decor: one node per decor item, in wire order, `slotValues` as the target's `partValues`). `inlineGraph` writes a Page's parts in before the Project List, which reads one of them.
  `ui/lib/parts-setup.ts`: "+ Car" under Parts, "Split into parts", and wiring a part added from the Add menu.
- **SDF scenes (`sdf` socket, category `sdf`, `lib/sdf-scene.ts`, `lib/sdf-render.ts`).** Modelling with signed distance fields is a tree of plain data on a wire: `SdfValue { kind: 'sdf', root, picture? }`,
  where a tree node is a `shape` (kind, position, rotation, half sizes, scale, colour), a `combine` (union / subtract / intersect, smoothness, ordered children), a `move` (position, rotation, scale) or a
  `mod` (mirror, repeat, round, shell, twist, bend, displace). Numbers are already resolved for the frame. The nodes are SDF Shape, SDF Boolean, SDF Transform (`sdf-transform`), SDF Modify and, inside every
  scene, SDF Render (`sdf-render`); none of them draws anything but the SDF Render.
  - **Ids are flat paths.** Every tree node carries `ctx.path` of the node that made it (`scene/shape1`, `outer/scene2/shape1`). Reading `ctx.path` makes the result depend on the path (kernel seam in
    `engine.ts`: one more flag next to `time` and `item`, the cache key then contains the node's path), so two copies of a node never share a cached value with the other copy's id. A scene wired into
    another arrives as ONE `move` node whose id is its SDF Render's path (it carries the scene's own Move / Rotate / Scale); `sdfPathTo(root, id)` lists the scenes a shape sits in.
  - **Structure vs numbers.** `sdfStructure` (kinds, operators, modifier kinds, tree shape, which repeat axes are on, picture used) selects the generated WGSL (`sdfSceneFn`); `packSdf` is every number as vec4
    slots in pre-order (shape 6, combine 1, move 4, mod 2), read as `u.q0 .. u.qN`. Dragging a slider compiles nothing (test: `pipelinesCreated` stays put).
  - **Limits**: at most 96 shapes per scene and 4096 copies after repeats and mirrors (`SDF_MAX_SHAPES`, `SDF_MAX_COPIES`); above them the SDF Render says so in plain words. One picture per scene
    (Extruded picture shapes share the first one wired); a shape of that kind without a picture is simply not there.
  - **Exactness.** Mirror, Repeat (copies that stay inside their cell), Round, Shell and Move keep exact distances; Twist, Bend and Displace do not, so the tracer multiplies its step by 0.6 / 0.6 / 0.7
    (`sdfStepScale`), Repeat by 0.85, Extruded picture by 0.9.
  - **Shared with SDF 3D** (`lib/sdf-prims.ts`): distance functions, combine operators with colour blending, the object frame (`toLocal`), the Material shade hook and the picture-to-field preparation, on top of
    `lib/gen-3d.ts` (camera, march, light, AO, shadows, depth, quality). SDF 3D renders exactly what it did.
  - **SDF Scene = a group** (`sdf-scene-group.ts`): a `group` node with `sdfScene: true` whose inside holds SDF nodes around a SDF Render called `render`. The scene's render settings are the exposed params of
    that node (shown with their groups and conditions: `lib/sdf-scene-params.ts`), camera / material / size are ports, outputs are `image`, `depth` and `sdf`. A scene wired into another scene's inside
    through a group input of type `sdf` ("SDF In") is combined there. **Placement rule**: SDF nodes can only be added inside an SDF Scene; the editor refuses add, paste and ungroup elsewhere with a toast
    (`sdfPlacementProblem`), the add menu hides them outside, and the engine tolerates a stray one (it only makes an `sdf` value nobody draws).
  - **Handles and picking in the viewer** (`ui/viewer/sdfView.ts`, `sdfHandles.ts`, `lib/sdf-eval.ts`, `ui/lib/sdf-view.ts`). The viewer shows the picture of the SDF Scene around the selected shape: `sdfPictureScene` finds it from the
    viewed node (the scene, its SDF Render, an SDF node inside, or the one scene feeding the viewed node), and an SDF node that is VIEWED (the eye) draws its nearest scene's SDF Render instead of "no image"
    (`sdfViewFallback`, applied where `Root.tsx` hands the view to the player). `loadSdfView` asks the engine for the SDF Render's `sdf` value of the current time (a small proxy: only the numbers are wanted) and the
    camera (wired, else the scene's built-in one). For a selected SDF Shape / SDF Transform, `chainOf` walks that evaluated tree down to the node and composes every `move` above it (the scene's own Move / Rotate / Size / Spin
    included, nested scenes too) into one frame; the handle sits at `toWorld(frame, ownPos)`, a drag is turned back with `toLocal` and written to the node's OWN posX..Z, Turn takes the parent rotation off (`localEuler`), Size
    is the ratio. Mirror, Repeat, Twist and Bend above the node are not undone (listed, a hint is shown): the handles belong to the original first copy. Tap to select: `lib/sdf-eval.ts` evaluates the same tree on the CPU
    (distances mirror `lib/sdf-prims.ts`), `sdfRay` sphere-traces the camera ray and names the shape with the smallest |distance| in its own frame; `planTap` decides what the tap does (inside: select the shape; outside: first
    tap selects the scene, a tap while it is selected goes in; a nested or wired-in scene selects its node instead of diving). Tests: `lib/sdf-eval.test.ts`, `ui/viewer/sdf-handles-gpu.test.ts` (handle vs rendered centroid,
    drag vs rendered shift, CPU hit distance vs the GPU depth picture), `ui/viewer/sdf-select.test.ts`.

  - **Baked grids: the `cloud` shape** (`SdfShapeNode.grid`, `lib/sdf-grid.ts`). Metaballs (and the points → shape wire) make a `shape` of kind `cloud` whose `grid` is an n x n x n cube (32..96 cells) of signed distance (scene units, smooth minimum of one ball per point) plus colour, centred on the shape's `pos`. It is still pure data (CPU readers: `sampleGrid`, used by `sdfDistance`). The renderer stacks all of a scene's grids into ONE picture `cld` (2048 wide, slice z at tile (z % cols, floor(z / cols)); r = distance, gba = colour; made by `packGrids`, uploaded with `gpu.dataTexture`, so identical grids are cached by content) and `packSdf` puts each grid's first row and slices per row into the size slot (`[cell, n, firstRow, cols]`). `cldSample` (SD_FUNCS.cloud) reads 8 texels with `textureLoad` (trilinear), adds the distance to the cube outside it, and the shape colour multiplies the baked colour. Inexact, so `sdfStepScale` is 0.75 with one. At most 20,000 points go into a grid (`MAX_BLOB_POINTS`); a scene holds as many grids as fit 8192 rows (about 17 of 96 cells).
- **Automatic settings on a phone or weak device** (`lib/device-class.ts`). The app and the web-game player say once at start, before anything is drawn, whether this is a phone or a weak device (`lightBrowser`, `ui/responsive/deviceDefaults.ts`); the command line and tests never do. Like the preview scale it is a performance policy handed down by the app, not a wire: only a setting left on **Automatic** (Depth Smoke's Quality, Live Depth's Speed) may follow it, an explicit choice renders the same everywhere (a heavy one says so with `ctx.note`). Automatic is the default of new nodes; `absent` keeps the old value for saved ones. With it Live Depth also leaves a gap between model runs (`LiveRun.rest`).
- **Heavy nodes: best settings and live warnings (`NodeDef.heavy`)** (kernel: `types.ts`; pure lib: `lib/work-mode.ts`). Two project-level ideas need to know which nodes are heavy: a **High quality render** (Export dialog, `ExportRequest.renderQuality: 'high'`, CLI `--render-quality high`) and a **Live project** (`ProjectSettings.workMode: 'live'`, "How you'll use this project"). A node takes part by declaring, next to `process`:
  ```ts
  heavy: {
    best: () => ({ quality: 'ultra' }),                       // params to change so the node uses its best DETAIL (never its look)
    liveWarning: (p, { cached }) => p.quality === 'ultra' ? 'Too many particles to keep up live. Pick Phone-friendly.' : null,
  },
  ```
  - `best(params)` gets the resolved params (defaults filled in) and returns a partial patch. `bestQualityGraph(graph, registry)` merges it into a COPY of the graph (skips bypassed nodes, goes into groups) and lists each change in plain words from the enum labels ("Quality: Phone-friendly → Ultra"). The exporter renders that copy; process results made for it are NOT written back (`onProcessResult` is dropped), so the project's params never change. Only raise detail (particle / grid / sample counts, quality enums, "use the cache" off); do not touch anything that changes the design. A param that a process signature depends on makes that result stale for the render: that is correct (a low-quality cache must not be served in a High quality render). A node with `NodeInstance.keepQuality` is left alone: the user switched it off in the list (Export dialog, Recorder), because its low quality is the look.
  - `liveWarning(params, { cached })` is shown on the node face and in the inspector only when the project is set to Live, and in the Go live dialog ("These may stutter live"). One short plain sentence, or null. `cached` = the node's process result exists and is current. Warn only for a real reason.
  - `liveWarnings(graph, registry, statusOf)` also applies ONE generic rule to every node with `process` whose `required` is not 'never': when its result is not done, "Needs “<process.title>” finished first to run live." (`statusOf` = `Engine.processStatus`, as for `pendingProcesses`.) A node's own `liveWarning` wins over the generic sentence.
  - In a project set to "Making a file" the inspector says "Final High quality render uses: Quality Ultra." (`bestNote`).
  - Nothing here is implicit: a node still only sees what is wired into it; `heavy` only changes the params of the export copy and some text. A new heavy node (a terrain with an erosion detail, a bigger simulation) just adds `heavy`; no change anywhere else. Test it with `lib/work-mode.test.ts` as the model.


## 3D shape tools (Solid in, Solid out)

A 3D shape travels on the `sdf` socket (labelled Solid). One-job nodes in `src/engine/nodes/shape3d/`, category `generate`, so they are allowed on the main graph and inside SDF Scenes:

| Node | Does |
| --- | --- |
| Transform 3D | Move, Rotate, Scale, Spin (whole turns per loop; the clock is read only when spinning) |
| Twist 3D / Bend 3D | Amount (degrees per unit) and Axis |
| Mirror 3D | Mirror X / Y / Z |
| Repeat 3D | Copies and Spacing on X / Y / Z |
| Bevel 3D | Rounding |
| Hollow 3D | Wall thickness |
| Displace 3D | Amount, Bump size, Animate (whole cycles) |

Each has outputs `solid` (first) and `image` (drawn with the default look of 3D Boolean, only when wanted: `optionalOutputs`), and inputs `solid`, `camera`, `material`, `size`. Shared parts live in `lib/shape3d-tool.ts`. The chain: 3D Object (Solid) -> 3D Boolean -> Transform 3D, so a boolean result is moved or animated as one piece (the 3D Boolean inspector has a button that adds the Transform 3D: `moveResult3d` in `lib/boolean-setup.ts`). SDF Modify is `hidden` (still loads and renders in old projects).
- **Picture layers (`ImageValue.layers`): conventions.** `depth` is a depth MAP: white = near, black = far, 0..1, as Depth from Image makes it (lib/depth.ts), never raw distance; `normal` is world-space normals packed 0..1 (`n * 0.5 + 0.5`); every layer has the picture's size. 3D Scene's Output AOVs converts its distance picture with `depthConvertPass` (range = the camera's distance to its target, +-2 units; no hit = black); its Depth output stays distance.

## Presets (node setups)

A preset is plain data that becomes an ordinary closed group: `src/engine/presets/` (mechanism, nothing material-specific) and one
folder per kind (`material/`). The placed group carries `preset: {kind, id}` in its params: the app then shows it as one node with its
few settings ("Presets" swaps it, "Place on node graph" opens it and removes the mark). Ids never change. MCP: `list_presets`, node
type `preset:<id>` with settings by their names, and preset names as `make_scene` looks.

How to add one (or a new kind, such as lights):

1. New kind only: add it to `PRESET_KINDS` in `presets/index.ts` (output socket, menu title, category, the node that offers it).
2. New kind only: put its list in `presets/<kind>/` and add it to `ALL` in `presets/index.ts`.
3. Write `NodePresetDef`: `id`, `title` (18 letters at most), `keywords`, one plain sentence of `description`.
4. `nodes`: `{id, type, params}`; only settings that differ from the defaults. `wires`: `"a.out -> b.in"`.
5. `output`: the `"node.port"` that leaves the group; its type must be the kind's.
6. `show`: 3 to 6 settings, the most useful first, `min` / `max` for a narrower slider; the rest `advanced: true`.
7. Every dependency is a real wire inside (materials: the Size setting is a Value node wired to each Texture scale, and as size over
   the usual size to each Relief scale, by `material()`, so the depth follows the Size).
8. `VK_ICD_FILENAMES=... node scripts/preset-thumbs.mjs <id>` writes `public/presets/<kind>/<id>.webp` (check it in; under 12 KB).
9. `--png <dir>` or `--sheet <file>` renders big pictures to judge it by; redo it if it is not recognisable without its name.
10. `npx vitest run src/engine/presets` checks every preset.
