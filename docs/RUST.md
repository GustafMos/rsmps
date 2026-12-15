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

Median of 30 runs (5 for the largest crowd), including all copying in and out. Machine: a shared cloud container, so expect noise.

| kernel | size | JS ms | Rust ms | speedup |
|---|---|---|---|---|
| labelComponentsEx | 256x144 blobby | 0.968 | 0.325 | 2.98x |
| labelComponentsEx | 256x144 speckle | 1.240 | 0.745 | 1.66x |
| labelComponentsEx | 256x256 blobby | 1.617 | 0.586 | 2.76x |
| labelComponentsEx | 256x256 speckle | 2.541 | 1.524 | 1.67x |
| crowd advance (switched off: under 1.3x) | 96x96 cells | 489.624 | 371.653 | 1.32x |
| crowd advance (switched off: under 1.3x) | 304x304 cells | 6330.564 | 5665.291 | 1.12x |
| surfaceTriangles | 3072 triangles | 0.447 | 0.128 | 3.50x |
| surfaceTriangles | 30720 triangles | 6.169 | 2.119 | 2.91x |
| surfaceTriangles | 122880 triangles | 24.151 | 9.458 | 2.55x |
| scatter (surface + copies) | 3072 tris, 400 copies | 1.355 | 0.899 | 1.51x |
| scatter (surface + copies) | 30720 tris, 4000 copies | 13.165 | 9.683 | 1.36x |
| labelComponentsEx | 256x144 blobby | 0.968 | 0.325 | 2.98x |
| labelComponentsEx | 256x144 speckle | 1.240 | 0.745 | 1.66x |
| labelComponentsEx | 256x256 blobby | 1.617 | 0.586 | 2.76x |
| labelComponentsEx | 256x256 speckle | 2.541 | 1.524 | 1.67x |
| crowd advance (switched off: under 1.3x) | 96x96 cells | 489.624 | 371.653 | 1.32x |
| crowd advance (switched off: under 1.3x) | 304x304 cells | 6330.564 | 5665.291 | 1.12x |
| surfaceTriangles | 3072 triangles | 0.447 | 0.128 | 3.50x |
| surfaceTriangles | 30720 triangles | 6.169 | 2.119 | 2.91x |
| surfaceTriangles | 122880 triangles | 24.151 | 9.458 | 2.55x |
| scatter (surface + copies) | 3072 tris, 400 copies | 1.355 | 0.899 | 1.51x |
| scatter (surface + copies) | 30720 tris, 4000 copies | 13.165 | 9.683 | 1.36x |

Not moved: the per-copy vertex loop of Scatter on Surface (the node as a whole gains less than the surface step alone), cloth
`substep`/`aero`, and the other hot spots listed in the profile (`lerpPose`, `dist2Tri`, `oneRound`, `refineOnce`, `stepOnce`).
