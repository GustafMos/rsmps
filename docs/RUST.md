# The Rust core

CPU-heavy loops can run as WebAssembly built from Rust. The rule: **the JavaScript version stays as the reference and the
fallback, and a kernel moves to Rust only when a benchmark shows it clearly faster (at least 1.3x, copying included).**

## Layout

- `rust/core/` is the crate (`rsmps_core`): no dependencies, plain C interface, no imports from JavaScript. One file per kernel in
  `src/`, exports in `lib.rs` (`rs_alloc`, `rs_free`, `rs_abi_version`). `jsmath.rs` has `Math.max/min/hypot` the way V8 does them.
- `scripts/build-wasm.mjs` builds it and writes `src/wasm/rsmps-core.wasm.ts` (bytes as text, committed). `--check` reports whether
  the committed file matches a fresh build. The app, the tests and the normal CI jobs never need Rust; only the `wasm` job does.
- `src/wasm/core.ts` loads it on first use (page, worker, Node, Electron). `getCore()` is null when WebAssembly is missing or
  `setCoreEnabled(false)` was called (tests): every kernel then runs its JavaScript version.

## Build

    rustup target add wasm32-unknown-unknown
    npm run build:wasm

Commit the regenerated `src/wasm/rsmps-core.wasm.ts` with the Rust change. Bump `ABI_VERSION` (lib.rs) and `CORE_ABI_VERSION`
(core.ts) when an exported function changes its arguments.

## Adding a kernel

1. Keep the JS function as `fooJs` (or a private `fooJs` method) and make `foo` pick the core when `getCore()` is set.
2. Write the Rust with the same maths: do the sums in f64, cast to f32 only where JS stores into a Float32Array, same order of
   operations, no fused multiply-add. Use `jsmath.rs` for `Math.hypot`, `Math.max`, `Math.min`.
3. Copy data in with `scratch()` (reused memory) and make views with `view()` after the last allocation: memory growth detaches
   old views. Never leave a Rust panic reachable: check inputs first and return a code that sends the caller to JS.
4. Add parity tests to `src/wasm/core.test.ts` (empty, 1x1, random, edge cases; exact equality for byte/float kernels).
5. Add a row to `src/bench/core-bench.test.ts` and run `CORE_BENCH=1 npx vitest run src/bench/core-bench.test.ts`.
   Below 1.3x: do not keep it.
6. Run the touched node's existing tests with the core on and off.

## Agreement with JavaScript

Integer and byte kernels, and float kernels without sin/cos/exp/pow, must be bit-identical to JS (parity tests assert exact equality).
Where a transcendental function is involved, V8 and Rust can differ in the last bit: allow 1e-5 relative in the parity test and run
the golden projects with the core on. If a golden changes, keep that kernel on JS.

## Kernels and numbers

Median of 30 runs (100 for cloth), including all copying in and out. Machine: a shared cloud container, so the JavaScript numbers
swing by up to 40 percent from run to run (cloth runs of the same build gave 1.3x to 2.2x); read the speedups as "about", not exact.
Run it with `CORE_BENCH=1 npx vitest run src/bench/core-bench.test.ts`.

| kernel | size | JS ms | Rust ms | speedup |
|---|---|---|---|---|
| labelComponentsEx | 256x144 blobby | 0.811 | 0.334 | 2.43x |
| labelComponentsEx | 256x144 speckle | 1.119 | 0.731 | 1.53x |
| labelComponentsEx | 256x256 blobby | 1.299 | 0.591 | 2.20x |
| labelComponentsEx | 256x256 speckle | 2.567 | 1.566 | 1.64x |
| surfaceTriangles | 3072 triangles | 0.313 | 0.162 | 1.93x |
| surfaceTriangles | 30720 triangles | 2.940 | 2.105 | 1.40x |
| surfaceTriangles | 122880 triangles | 22.282 | 8.566 | 2.60x |
| scatter, whole node work (surface + copies) | 3072 tris, 400 copies | 1.774 | 1.578 | 1.12x |
| scatter, whole node work (surface + copies) | 30720 tris, 4000 copies | 18.400 | 15.520 | 1.19x |
| cloth flag, one frame (8 small steps) | 36x24 = 864 particles | 1.668 | 1.096 | 1.52x |
| cloth drape over a sphere and floor, one frame | 36x36 = 1296 particles | 2.442 | 1.535 | 1.59x |
| cloth flag, one frame | 72x48 = 3456 particles (4x) | 7.048 | 5.129 | 1.37x |
| cloth drape, one frame | 72x72 = 5184 particles (4x) | 9.586 | 7.064 | 1.36x |
| GIF frame (palette, dither, LZW) | 960x540, no dither | 43.0 | 36.6 | 1.18x |
| GIF frame (palette, dither, LZW) | 960x540, ordered (default) | 263.2 | 139.2 | 1.89x |
| GIF frame (palette, dither, LZW) | 960x540, floyd | 240.7 | 75.6 | 3.18x |
| GIF LZW alone | 960x540 | 8.06 | 5.01 | 1.61x |
| Snappy (MOV/HAP) | 960x540 RGBA | 31.17 | 18.06 | 1.73x |
| DXT Hap1 | 960x540 | 33.08 | 8.19 | 4.04x |
| DXT Hap5 | 960x540 | 34.91 | 9.23 | 3.78x |
| DXT HapY | 960x540 | 72.89 | 13.33 | 5.47x |
| Stabilize estimateMotion | 1280x720 frame pair | 8.27 | 5.14 | 1.61x |
| Stabilize, one video frame (grey + pyramid + motion) | 1280x720 | 13.96 | 9.77 | 1.43x |

Cloth (`rust/core/src/cloth.rs`): one call per frame does the wind, every small step, the pass over the links, air, pins and all
collider kinds; positions and speeds are copied in and out once per frame (the core keeps nothing between frames, so there is
nothing to free). Bit-identical to JavaScript: the parity tests compare 60 frames exactly.

Export encoders (`gif.rs`, `snappy.rs`, `dxt.rs`) and Stabilize (`stabilize.rs`): byte-identical output and identical offsets, tested
against the JS versions, with the out-of-memory fallback. GIF with dithering off is only about 1.2x (the default, ordered, is about
1.9x); it is never slower, so it stays on the core. For Stabilize, the corner search and the patch matching of every corner run in
one call per frame pair; turning the video frame into the small grey picture (`toGrey`) stays JavaScript (a Rust version was
only 1.15x faster once the picture is copied in, so it was dropped). The numbers swing from run to run on this machine.

Not moved: the per-copy vertex loop of Scatter on Surface (measured: about 4 of 11 ms of the node; moving it would take the node to
about 1.6x at best, not clearly above 1.5x, for a lot of code), and the other hot spots of the profile (`lerpPose`, `dist2Tri`,
`oneRound`, `refineOnce`, `stepOnce`). The Rearrange Pixels crowd step was tried on the core, gave only 1.1x to 1.3x (it is memory
bound) and was removed.

## Running tests with the core off

`CORE_OFF=1 npx vitest run <files>` runs the tests with every kernel on its JavaScript version (`src/wasm/core-off.setup.ts`).
