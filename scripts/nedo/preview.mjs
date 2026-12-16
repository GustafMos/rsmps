// Dev script for the Detailed (neural) cloth look gate. Not shipped, not run by CI.
//
// Simulates three short scenes with the Fast cloth (`Cloth`, XPBD) and the Detailed cloth (`NeuralClothCpu`, the NeDO weights) on the SAME
// grid, settings, pins, wind and colliders, then draws both side by side (left = Fast, right = Detailed) and writes
//   <out>/<scene>.mp4            the clip
//   <out>/<scene>-sheet.png      contact sheet: 6 frames, top row Fast, bottom row Detailed
//   <out>/<scene>-timing.json    CPU ms per frame of each solver, network runs per frame, stretch and sag of each (interior edges, mean sag), stability
//
// Scenes: hang (a sheet hanging from a rod that sways), flag (the Flag node's layout at Wind 4), drape (the Cloth node's sheet over its ball).
// Drawing: a small software rasteriser in this file (z-buffer, two sided Lambert, picture checker so folds and stretch show). It uses the
// real cloth layouts and the real cloth mesh normals, but NOT the app's 3D renderer (that needs a graphics device; this runs anywhere).
//
// Usage (from the repo root; needs ffmpeg on the PATH):
//   npx tsx scripts/nedo/preview.mjs <hang|flag|drape|all> [--quality phone|normal] [--frames N] [--iterations N]
//                                    [--weights file.pt] [--out dir] [--fabric silk|cotton|canvas|heavy]
// `all` runs the three scenes as three processes at once.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const scene = args[0] ?? 'all';
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const outDir = resolve(opt('out', '/mnt/project-files/nedo-cloth/gate2'));
const quality = opt('quality', 'phone');
const fabric = opt('fabric', 'cotton');
const weightsFile = resolve(opt('weights', join(root, 'test-assets/nedo/2026-12-05.pt')));
const tag = opt('tag', quality === 'phone' ? '' : `-${quality}`);
const FPS = 30;

if (scene === 'all') {
  const kids = ['hang', 'flag', 'drape'].map((s) => new Promise((done) => {
    const c = spawn(process.execPath, [join(root, 'node_modules/tsx/dist/cli.mjs'), fileURLToPath(import.meta.url), s, ...args.slice(1)], { stdio: 'inherit' });
    c.on('exit', (code) => done(code));
  }));
  const codes = await Promise.all(kids);
  process.exit(codes.some((c) => c) ? 1 : 0);
}
if (spawnSync('ffmpeg', ['-version']).status !== 0) throw new Error('ffmpeg is needed on the PATH');
mkdirSync(outDir, { recursive: true });

const { readNedoCheckpoint } = await import('../../src/engine/lib/cloth/neural/pt.ts');
const { NeuralClothCpu } = await import('../../src/engine/lib/cloth/neural/cpu.ts');
const { Cloth } = await import('../../src/engine/lib/cloth/solver.ts');
const { clothSettings } = await import('../../src/engine/lib/cloth/presets.ts');
const { flagLayout, flagFrame } = await import('../../src/engine/lib/cloth/flag.ts');
const { drapeSettings, drapeStart, drapeColliders, drapeWind, SHAPES } = await import('../../src/engine/lib/cloth/drape.ts');
const { gridNormals } = await import('../../src/engine/lib/cloth/mesh.ts');
const { neuralSettings } = await import('../../src/engine/lib/cloth/neural/choose.ts');
const { buildNeuralModel } = await import('../../src/engine/lib/cloth/neural/model.ts');

const weights = readNedoCheckpoint(new Uint8Array(readFileSync(weightsFile)));
// the shipped numbers for this quality (B2): iterations x small steps; `--iterations N` overrides the iterations

// ---------------------------------------------------------------- scenes
/** Each scene: settings, start pose, frameAt(f), camera, static props to draw, default frame count. */
function makeScene(name) {
  if (name === 'hang') {
    const s = clothSettings({ width: 1.2, height: 1.2, fabric, quality, fps: FPS, pins: [] });
    const { nx, ny } = s;
    s.pins = Array.from({ length: nx }, (_, i) => i);
    const start = new Float64Array(nx * ny * 3);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = (j * nx + i) * 3;
      start[k] = (i / (nx - 1) - 0.5) * 1.2;
      start[k + 1] = 1.5 - (j / (ny - 1)) * 1.2;
    }
    const pinsAt = (f) => {
      // the rod sways sideways for the first 1.5 s, then stops: a hanging sheet that is pushed, then settles
      const t = f / FPS;
      const dx = t < 1.5 ? 0.25 * Math.sin((t / 1.5) * Math.PI * 2) : 0;
      const out = new Float64Array(s.pins.length * 3);
      s.pins.forEach((p, q) => out.set([start[p * 3] + dx, start[p * 3 + 1], start[p * 3 + 2]], q * 3));
      return out;
    };
    return {
      settings: s, start, frames: 120, pinsAt0: pinsAt(0),
      frameAt: (f) => ({ pins: pinsAt(f), colliders: [{ kind: 'plane', normal: [0, 1, 0], offset: 0 }] }),
      cam: { eye: [0.9, 1.0, -3.4], target: [0, 0.8, 0], fov: 38 },
      props: { floor: true, rod: { y: 1.5, x: (f) => pinsAt(f)[0] + 0.6, half: 0.65 } },
    };
  }
  if (name === 'flag') {
    const layout = flagLayout({ aspect: 1.5, width: 1.5, wind: 4, windDir: 0, gusts: 0.4, fabric, pole: true, quality, fps: FPS });
    const fr = flagFrame(layout);
    return {
      settings: layout.settings, start: layout.start, warmup: layout.warmup, frames: 120, pinsAt0: layout.pinTargets,
      frameAt: () => fr,
      cam: { eye: [1.0, 1.3, -4.6], target: [0.9, 1.3, 0], fov: 40 },
      props: { floor: true, pole: { height: layout.poleHeight, radius: layout.poleRadius } },
    };
  }
  if (name === 'drape') {
    const spec = { size: 2, hold: 'none', drop: 0.4, fabric, quality, fps: FPS };
    const s = drapeSettings(spec);
    const ball = [{ kind: 'sphere', center: [...SHAPES.ball.centre], radius: SHAPES.ball.radius }];
    const f0 = drapeStart(s, spec, { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] });
    const fr = { pins: f0.pinTargets, wind: drapeWind(0, 0), colliders: drapeColliders(ball, f0.ground) };
    return {
      settings: s, start: f0.start, frames: 150, pinsAt0: f0.pinTargets,
      frameAt: () => fr,
      cam: { eye: [1.9, 1.6, -3.3], target: [0, 0.5, 0], fov: 40 },
      props: { floor: true, ball: { c: SHAPES.ball.centre, r: SHAPES.ball.radius } },
    };
  }
  throw new Error(`Unknown scene ${name} (hang, flag, drape, all)`);
}

// ---------------------------------------------------------------- simulate
const sc = makeScene(scene);
const nFrames = Number(opt('frames', sc.frames));
const nset = neuralSettings(sc.settings, quality);
const iterations = Number(opt('iterations', nset.neural.iterations));
const nmodel = buildNeuralModel(nset);
const interior = (p) => { // longest edge over rest length, edges that touch no pinned point
  let worst = 0;
  for (let e = 0; e < nmodel.edges.length / 2; e++) {
    const a = nmodel.edges[e * 2], b = nmodel.edges[e * 2 + 1];
    if (nmodel.pinned[a] || nmodel.pinned[b]) continue;
    worst = Math.max(worst, Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]) / nmodel.restEdgeLength[e]);
  }
  return worst;
};
const sagOf = (p) => { // how far the free (last) column is below where it started, for the flag
  if (scene !== 'flag') return 0;
  let s = 0;
  for (let j = 0; j < ny0; j++) s += sc.start[(j * nx0 + nx0 - 1) * 3 + 1] - p[(j * nx0 + nx0 - 1) * 3 + 1];
  return s / ny0;
};
const { nx: nx0, ny: ny0 } = sc.settings;
// the XPBD run-up: both sides start from the same frame 0 (the Neural cloth takes over from its pose and velocity, as the Cache simulation job does)
const xpWarm = new Cloth(sc.settings);
xpWarm.reset(sc.start, sc.pinsAt0.length ? sc.pinsAt0 : null);
for (let w = 0; w < (sc.warmup ?? 0); w++) xpWarm.step(sc.frameAt(0));
const warmPos = Float64Array.from(xpWarm.pos), warmVel = Float64Array.from(xpWarm.vel);
function simulate(label, make) {
  const c = make();
  c.reset(warmPos, sc.pinsAt0.length ? sc.pinsAt0 : null, label === 'detailed' ? warmVel : undefined);
  if (label === 'fast') c.vel.set(warmVel);
  const frames = [];
  const times = [];
  const stretch = [];
  const sag = [];
  let bad = -1;
  for (let f = 0; f < nFrames; f++) {
    const t0 = performance.now();
    c.step(sc.frameAt(f));
    times.push(performance.now() - t0);
    frames.push(Float32Array.from(c.pos));
    stretch.push(interior(c.pos));
    sag.push(sagOf(c.pos));
    if (bad < 0 && (c.unstable || frames[f].some((v) => !Number.isFinite(v)))) bad = f;
    if (f % 10 === 9) process.stderr.write(`[${scene}/${label}] frame ${f + 1}/${nFrames}, ${(times.slice(-10).reduce((a, b) => a + b, 0) / 10).toFixed(0)} ms/frame\n`);
  }
  const avg = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  return { frames, ms: avg(times), unstableAt: bad, maxStretch: Math.max(...stretch), meanStretch: avg(stretch), meanSag: avg(sag), maxSag: Math.max(...sag) };
}
const fast = simulate('fast', () => new Cloth(sc.settings));
const det = simulate('detailed', () => new NeuralClothCpu(nset, weights, { iterations }));
const r3 = (v) => Math.round(v * 1000) / 1000;
const timing = { scene, quality, fabric, grid: [sc.settings.nx, sc.settings.ny], frames: nFrames, iterations, smallSteps: nmodel.substeps, networkRunsPerFrame: iterations * nmodel.substeps, fastMsPerFrame: fast.ms, detailedMsPerFrame: det.ms, detailedUnstableAtFrame: det.unstableAt,
  stretch: { fastMax: r3(fast.maxStretch), fastMean: r3(fast.meanStretch), detailedMax: r3(det.maxStretch), detailedMean: r3(det.meanStretch) },
  sagMetres: { fastMean: r3(fast.meanSag), detailedMean: r3(det.meanSag), fastMax: r3(fast.maxSag), detailedMax: r3(det.maxSag) } };
console.error(JSON.stringify(timing));
writeFileSync(join(outDir, `${scene}${tag}-timing.json`), JSON.stringify(timing, null, 1));

// ---------------------------------------------------------------- draw
const W = 480, H = 360, SS = 2; // output size, supersampling
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function makeCamera(cam, w, h) {
  const f = norm(sub3(cam.target, cam.eye));
  const right = norm(cross([0, 1, 0], f)); // +x is on the right when looking along +z (the app's convention)
  const up = cross(f, right);
  const k = 1 / Math.tan((cam.fov * Math.PI) / 360);
  return { eye: cam.eye, f, right, up, project(p) {
    const d = sub3(p, cam.eye);
    const z = dot(d, f);
    return [w / 2 + ((dot(d, right) * k) / z) * (h / 2), h / 2 - ((dot(d, up) * k) / z) * (h / 2), z];
  } };
}

const LIGHT = norm([-0.5, 0.8, -0.6]);

/** Draw triangles into an RGB buffer with a z-buffer. `shade(px)` gets {n, u, v, front, p} and returns [r,g,b] 0..255. */
function drawMesh(img, zbuf, cam, pos, nrm, uv, idx, shade) {
  const w = img.w, h = img.h;
  const sp = [];
  for (let i = 0; i < pos.length / 3; i++) sp.push(cam.project([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]));
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const A = sp[a], B = sp[b], C = sp[c];
    if (A[2] < 0.05 || B[2] < 0.05 || C[2] < 0.05) continue;
    const minx = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))), maxx = Math.min(w - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
    const miny = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))), maxy = Math.min(h - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
    const den = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
    if (Math.abs(den) < 1e-12) continue;
    for (let y = miny; y <= maxy; y++) {
      for (let x = minx; x <= maxx; x++) {
        const px = x + 0.5, py = y + 0.5;
        const l0 = ((B[1] - C[1]) * (px - C[0]) + (C[0] - B[0]) * (py - C[1])) / den;
        const l1 = ((C[1] - A[1]) * (px - C[0]) + (A[0] - C[0]) * (py - C[1])) / den;
        const l2 = 1 - l0 - l1;
        if (l0 < 0 || l1 < 0 || l2 < 0) continue;
        const iw = l0 / A[2] + l1 / B[2] + l2 / C[2];
        const z = 1 / iw;
        if (z >= zbuf[y * w + x]) continue;
        const p0 = l0 / A[2] * z, p1 = l1 / B[2] * z, p2 = l2 / C[2] * z; // perspective-correct weights
        const n = norm([nrm[a * 3] * p0 + nrm[b * 3] * p1 + nrm[c * 3] * p2, nrm[a * 3 + 1] * p0 + nrm[b * 3 + 1] * p1 + nrm[c * 3 + 1] * p2, nrm[a * 3 + 2] * p0 + nrm[b * 3 + 2] * p1 + nrm[c * 3 + 2] * p2]);
        const pw = [pos[a * 3] * p0 + pos[b * 3] * p1 + pos[c * 3] * p2, pos[a * 3 + 1] * p0 + pos[b * 3 + 1] * p1 + pos[c * 3 + 1] * p2, pos[a * 3 + 2] * p0 + pos[b * 3 + 2] * p1 + pos[c * 3 + 2] * p2];
        const front = dot(n, norm(sub3(pw, cam.eye))) < 0;
        const u = uv ? uv[a * 2] * p0 + uv[b * 2] * p1 + uv[c * 2] * p2 : 0;
        const v = uv ? uv[a * 2 + 1] * p0 + uv[b * 2 + 1] * p1 + uv[c * 2 + 1] * p2 : 0;
        const rgb = shade({ n, u, v, front, p: pw });
        zbuf[y * w + x] = z;
        const o = (y * w + x) * 3;
        img.data[o] = rgb[0]; img.data[o + 1] = rgb[1]; img.data[o + 2] = rgb[2];
      }
    }
  }
}

function sphereMesh(c, r, nu = 28, nv = 18) {
  const pos = [], nrm = [], idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const th = (i / nu) * Math.PI * 2, ph = (j / nv) * Math.PI;
    const n = [Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)];
    pos.push(c[0] + r * n[0], c[1] + r * n[1], c[2] + r * n[2]); nrm.push(...n);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, d = a + nu + 1, e = d + 1; idx.push(a, d, b, b, d, e); }
  return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), idx };
}
function cylinderMesh(x, z, y0, y1, r, n = 14) {
  const pos = [], nrm = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pos.push(x + r * c, y0, z + r * s, x + r * c, y1, z + r * s); nrm.push(c, 0, s, c, 0, s);
  }
  for (let i = 0; i < n; i++) { const b = i * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
  return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), idx };
}
function floorMesh(half = 6, n = 12) {
  const pos = [], nrm = [], uv = [], idx = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { pos.push((i / n - 0.5) * 2 * half, 0, (j / n - 0.5) * 2 * half); nrm.push(0, 1, 0); uv.push(i / n * n, j / n * n); }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, d = a + n + 1, e = d + 1; idx.push(a, d, b, b, d, e); }
  return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), uv: Float32Array.from(uv), idx };
}
const FLOOR = floorMesh();
const ballMesh = sc.props.ball ? sphereMesh(sc.props.ball.c, sc.props.ball.r) : null;
const poleM = sc.props.pole ? cylinderMesh(0, 0, 0, sc.props.pole.height, sc.props.pole.radius * 1.6) : null;

// cloth topology, uvs, shared by every frame
const { nx, ny } = sc.settings;
const clothIdx = [];
const clothUv = new Float32Array(nx * ny * 2);
for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { clothUv[(j * nx + i) * 2] = i / (nx - 1); clothUv[(j * nx + i) * 2 + 1] = j / (ny - 1); }
for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) { const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1; clothIdx.push(a, c, b, b, c, d); }
const cells = Math.max(6, Math.round(Math.max(nx, ny) / 2)); // checker cells across the long side

function renderFrame(positions, f) {
  const w = W * SS, h = H * SS;
  const img = { w, h, data: new Uint8Array(w * h * 3) };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { // plain sky gradient
    const t = y / h, o = (y * w + x) * 3;
    img.data[o] = 200 - 40 * t; img.data[o + 1] = 214 - 40 * t; img.data[o + 2] = 232 - 30 * t;
  }
  const zbuf = new Float32Array(w * h).fill(1e9);
  const cam = makeCamera(sc.cam, w, h);
  const lit = (n, two) => 0.38 + 0.62 * (two ? Math.abs(dot(n, LIGHT)) : Math.max(0, dot(n, LIGHT)));
  if (sc.props.floor) drawMesh(img, zbuf, cam, FLOOR.pos, FLOOR.nrm, FLOOR.uv, FLOOR.idx, ({ u, v, n }) => {
    const k = (Math.floor(u) + Math.floor(v)) & 1;
    const b = (k ? 150 : 168) * lit(n, false) / 0.99;
    return [b, b * 1.02, b * 1.06];
  });
  if (ballMesh) drawMesh(img, zbuf, cam, ballMesh.pos, ballMesh.nrm, null, ballMesh.idx, ({ n }) => { const l = lit(n, false); return [70 * l, 118 * l, 210 * l]; });
  if (poleM) drawMesh(img, zbuf, cam, poleM.pos, poleM.nrm, null, poleM.idx, ({ n }) => { const l = lit(n, false); return [190 * l, 190 * l, 196 * l]; });
  if (sc.props.rod) {
    const rod = sc.props.rod, cx = rod.x(f);
    const r = cylinderMesh(0, 0, -rod.half, rod.half, 0.02);
    const pos = new Float32Array(r.pos.length);
    for (let i = 0; i < r.pos.length; i += 3) { pos[i] = r.pos[i + 1]; pos[i + 1] = rod.y + r.pos[i]; pos[i + 2] = r.pos[i + 2]; } // lying along x
    const nr = new Float32Array(r.nrm.length);
    for (let i = 0; i < r.nrm.length; i += 3) { nr[i] = r.nrm[i + 1]; nr[i + 1] = r.nrm[i]; nr[i + 2] = r.nrm[i + 2]; }
    for (let i = 0; i < pos.length; i += 3) pos[i] += cx;
    drawMesh(img, zbuf, cam, pos, nr, null, r.idx, ({ n }) => { const l = lit(n, false); return [120 * l, 90 * l, 60 * l]; });
  }
  const nrm = gridNormals(nx, ny, positions, new Float32Array(nx * ny * 3));
  drawMesh(img, zbuf, cam, positions, nrm, clothUv, clothIdx, ({ n, u, v, front }) => {
    const l = lit(n, true);
    const chk = (Math.floor(u * cells) + Math.floor(v * cells)) & 1;
    const base = front ? (chk ? [226, 70, 62] : [244, 118, 96]) : (chk ? [140, 40, 50] : [168, 66, 74]);
    return [base[0] * l, base[1] * l, base[2] * l];
  });
  // box filter down
  const out = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
    let s = 0;
    for (let a = 0; a < SS; a++) for (let b = 0; b < SS; b++) s += img.data[((y * SS + a) * w + x * SS + b) * 3 + c];
    out[(y * W + x) * 3 + c] = Math.min(255, Math.round(s / (SS * SS)));
  }
  return out;
}

// tiny 5x7 font for the two labels
const GLYPH = {
  F: ['11111', '10000', '11110', '10000', '10000', '10000', '10000'], A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'], T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'], E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'], L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
};
function label(buf, bw, text, x0, y0, scale = 3) {
  let x = x0;
  for (const ch of text) {
    const g = GLYPH[ch];
    for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (g[r][c] === '1') {
      for (let a = 0; a < scale; a++) for (let b = 0; b < scale; b++) { const o = ((y0 + r * scale + a) * bw + x + c * scale + b) * 3; buf[o] = 20; buf[o + 1] = 20; buf[o + 2] = 20; }
    }
    x += 6 * scale;
  }
}

const left = [], right = [];
for (let f = 0; f < nFrames; f++) {
  left.push(renderFrame(fast.frames[f], f));
  right.push(renderFrame(det.frames[f], f));
}
function sideBySide(a, b) {
  const out = new Uint8Array(W * 2 * H * 3);
  for (let y = 0; y < H; y++) {
    out.set(a.subarray(y * W * 3, (y + 1) * W * 3), y * W * 6);
    out.set(b.subarray(y * W * 3, (y + 1) * W * 3), y * W * 6 + W * 3);
  }
  label(out, W * 2, 'FAST', 10, 10);
  label(out, W * 2, 'DETAILED', W + 10, 10);
  for (let y = 0; y < H; y++) for (let c = 0; c < 3; c++) { out[(y * W * 2 + W) * 3 + c] = 255; }
  return out;
}
const mp4 = join(outDir, `${scene}${tag}.mp4`);
const ff = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W * 2}x${H}`, '-r', String(FPS), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', mp4],
  { input: Buffer.concat(left.map((l, i) => Buffer.from(sideBySide(l, right[i])))), maxBuffer: 1 << 30 });
if (ff.status !== 0) console.error('ffmpeg failed:', String(ff.stderr));

// contact sheet: 6 frames, top row Fast, bottom row Detailed
const TW = 320, TH = 240, N = 6;
const sheet = new Uint8Array(TW * N * TH * 2 * 3).fill(255);
const resize = (src, dst, dx, dy) => {
  for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) for (let c = 0; c < 3; c++) {
    const sx = ((x + 0.5) * W) / TW - 0.5, sy = ((y + 0.5) * H) / TH - 0.5;
    const x0 = Math.max(0, Math.min(W - 2, Math.floor(sx))), y0 = Math.max(0, Math.min(H - 2, Math.floor(sy)));
    const fx = sx - x0, fy = sy - y0;
    const g = (xx, yy) => src[(yy * W + xx) * 3 + c];
    const v = g(x0, y0) * (1 - fx) * (1 - fy) + g(x0 + 1, y0) * fx * (1 - fy) + g(x0, y0 + 1) * (1 - fx) * fy + g(x0 + 1, y0 + 1) * fx * fy;
    dst[((dy + y) * TW * N + dx + x) * 3 + c] = v;
  }
};
for (let k = 0; k < N; k++) {
  const f = Math.round(((k + 1) / N) * (nFrames - 1));
  resize(left[f], sheet, k * TW, 0);
  resize(right[f], sheet, k * TW, TH);
}
label(sheet, TW * N, 'FAST', 6, 6, 2);
label(sheet, TW * N, 'DETAILED', 6, TH + 6, 2);
const png = join(outDir, `${scene}${tag}-sheet.png`);
const fp = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${TW * N}x${TH * 2}`, '-i', '-', '-frames:v', '1', png], { input: Buffer.from(sheet), maxBuffer: 1 << 28 });
if (fp.status !== 0) console.error('ffmpeg failed:', String(fp.stderr));
console.error(`wrote ${mp4} and ${png}`);
