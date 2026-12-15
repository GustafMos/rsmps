# Speed baseline and big graphs

Rule: GPU first, measure first. A 200+ node graph must not lag while it is edited live.

## The speed report

`npm run speed` (`npm run speed -- path/report.md`, options `--frames 12 --width 480`) renders every golden project (docs/GOLDEN.md) a few
frames headless, picks the five heaviest, renders those for N frames in two passes (normal timing = the page's CPU time; measure mode
`Engine.measureGpu` = the Speed panel's "Include graphics card time", so the node waits for the card) and writes `speed-report.md`: the
five slowest steps overall, the heaviest projects, and a per-node table (ms per frame, ms per render, CPU ms, GPU ms, runs on).
Code: `src/bench/speed.ts`, `scripts/speed.mjs`. `release.yml` runs it after the installers are up on ubuntu (software Vulkan, so the
numbers are relative) and attaches `speed-report.md` to the release; the job is `continue-on-error` and has a 5 minute limit.

## Every node type on its own

`SWEEP_RUN=1 SWEEP_OUT=out/node-sweep.json npx vitest run src/bench/node-sweep.test.ts` (`SWEEP_ONLY=a,b`, `SWEEP_CATEGORY=track`) evaluates every
node type alone in a tiny graph with animated sources and writes a table sorted by the page's own time per frame, with the time spent
waiting inside read-backs. Use it to find what is worth moving to the graphics card or to the Rust core (docs/RUST.md). Add
`--pool=forks --execArgv=--cpu-prof --execArgv=--cpu-prof-dir=out/prof` for a CPU profile of the run.

Live work has its own two benches: `LIVE_BENCH=1 npx vitest run src/bench/live-history.bench.test.ts` (look-back effects on a live source)
and `FINDER_BENCH=1 npx vitest run src/engine/lib/track-detect.bench.test.ts` (finders with and without the wait).

## The 200 node edit benchmark

`src/bench/big-graph.ts` makes a deterministic 200 node project (lanes of common 2D nodes from noise / gradient / shape / pattern /
animated noise / a live stand-in, branches that merge again, a tree of Merge nodes into one Image Out). `src/bench/edit-bench.ts` makes
edits with the real Editor store, renders with the real engine, and does what the player does per edit and per frame (render key,
live stamp, one evaluation). Run by hand:

    BENCH_RUN=1 npx vitest run src/bench/edit-bench.test.ts            # 640x360
    BENCH_RUN=1 BENCH_W=1280 BENCH_H=720 npx vitest run src/bench/edit-bench.test.ts

It prints four tables: static-node memory off (how it was) and on, each with animated + live sources and with everything still.
Without a GPU adapter set `VK_ICD_FILENAMES` to a Mesa lavapipe ICD.

## What an edit does (engine)

Results are cached by content (type, settings, keys of the inputs). An edit never invalidates caches or rebuilds pipelines: unchanged
nodes get the same keys, and shader pipelines are cached by shader text. The costs that remained for big graphs:

1. The per-node fast path (`staticNodes`) was keyed by the document OBJECT. Every edit, and every frame of a graph with live sources
   (the player stamps a tick into a copy), is a new object, so a whole-graph walk and hash ran each time, and when the results of all
   nodes did not fit the cache budget (about 55 pictures at 720p) the still nodes were rendered again every frame: 60 of 200 nodes at
   1280x720, 100 at 1920x1080, for an edit that touched nothing. Fixed: `staticByStruct` in `src/engine/engine.ts` finds a static node by
   its structure (`structSig`) plus the evaluation context, across document objects, and the entries the last evaluation was served by
   (`frontier`, the static root) are evicted last. Tests: `src/engine/__tests__/edit-rerender.test.ts`.
2. `structSig` sorted wires of one socket; it now keeps the order of wires into a socket (Stack layers).

## Graph editor (not measurable headless)

See the findings in the hand-over notes of piece 11: per-node store subscriptions, Wires recomputing all layouts and routes on every
nodes/edges change, `viewVersion` re-render of Wires. The JS cost of the selectors and routing measured under 3 ms per edit at 200
nodes; the React / DOM cost needs a browser profile.
