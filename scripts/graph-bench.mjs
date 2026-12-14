// Graph editor speed (UI side): a 250-node graph in a real Chromium against a running dev server.
//
//   npx vite --port 5199        (another terminal)
//   node scripts/graph-bench.mjs [--url http://localhost:5199] [--nodes 250] [--nocull 1] [--shot /mnt/project-files/0.9-beta11/graph-250.png]
//
// Measures, per scenario: React commits and the render time React reports for them, script / layout / style time (Chrome metrics), wall time.
//   a) dragging one node with the mouse, 60 moves     b) changing one slider (setParam) 60 times     c) adding a wire (connect) x10
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

const req = createRequire(import.meta.url);
function load(name) {
  try { return req(name); } catch { /* global folder */ }
  for (const root of ['/opt/node-tools/node_modules', execSync('npm root -g').toString().trim()]) {
    try { return createRequire(root + '/')(name); } catch { /* next */ }
  }
  throw new Error('cannot load ' + name);
}
const { chromium } = load('playwright');
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const URL_ = arg('url', 'http://localhost:5199');
const N = Number(arg('nodes', '250'));
const SHOT = arg('shot', '');

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--enable-unsafe-webgpu', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.addInitScript(() => {
  const w = window;
  w.__commits = { n: 0, ms: 0 };
  w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, renderers: new Map(), inject() { return 1; }, onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, checkDCE() {},
    onCommitFiberRoot(_id, root) {
      w.__commits.n++; w.__commits.ms += root.current.actualDuration || 0;
      // which components did work in this commit (self time, dev build): w.__who
      const who = (w.__who ??= {});
      const walk = (f) => {
        for (; f; f = f.sibling) {
          if (f.flags & 1 && f.actualDuration !== undefined) {
            let self = f.actualDuration; for (let c = f.child; c; c = c.sibling) self -= c.actualDuration || 0;
            const nm = typeof f.type === 'function' ? (f.type.displayName || f.type.name) : (f.type && f.type.type ? (f.type.type.displayName || f.type.type.name) : typeof f.type === 'string' ? '<' + f.type + '>' : null);
            if (nm) { const r = (who[nm] ??= { n: 0, ms: 0 }); r.n++; r.ms += Math.max(0, self); }
          }
          if (f.child && f.child.return === f) walk(f.child);
        }
      };
      walk(root.current);
    },
  };
});
await page.goto(URL_);
await page.waitForFunction(() => window.__rsmps && window.__rsmps.ed, null, { timeout: 120000 });

await page.evaluate((N) => {
  const { ed, io } = window.__rsmps;
  const types = ['color-adjust', 'levels', 'saturation', 'exposure', 'tint', 'blur', 'sharpen', 'pixelate', 'posterize', 'invert', 'bloom', 'glow', 'transform', 'flip'];
  const nodes = [], edges = [];
  const lanes = Math.round(N / 16);
  let k = 0;
  for (let l = 0; l < lanes; l++) {
    let prev = null;
    for (let i = 0; i < 16 && nodes.length < N; i++) {
      const type = i === 0 ? (l % 2 ? 'gradient' : 'noise') : types[(l * 7 + i * 3) % types.length];
      const def = io.registry.get(type);
      const params = {};
      for (const [pk, p] of Object.entries(def.params)) if (p.default !== undefined) params[pk] = p.default;
      const id = `b${++k}`;
      nodes.push({ id, type, x: i * 250, y: l * 190, params });
      if (prev) edges.push({ id: `be${edges.length}`, from: { node: prev, port: 'image' }, to: { node: id, port: Object.keys(def.inputs)[0] } });
      prev = id;
    }
  }
  const g = ed.state.graph ?? ed.level;
  ed.loadGraph({ ...g, nodes, edges });
}, N);
await page.waitForTimeout(2500);
const info = await page.evaluate(() => ({ nodes: document.querySelectorAll('.rs-node').length, edges: window.__rsmps.ed.level.edges.length, fps: window.__rsmps.ed.level.project?.fps }));
console.log('graph', JSON.stringify(info));
await page.evaluate(() => { window.__rsmps.ed.state && 0; });
// frame so the whole graph is visible and nodes are clickable
await page.keyboard.press('Home');
await page.waitForTimeout(600);
// big graphs: zoom in on the middle so about 40 nodes are on screen (the rest is what culling skips)
if (N > 300) {
  await page.evaluate(() => {
    const { ed, graphCtl: c } = window.__rsmps;
    const mid = ed.level.nodes[Math.floor(ed.level.nodes.length / 2)];
    c.view.zoom = 0.35; c.view.x = c.size.w / 2 - (mid.x + 125) * 0.35; c.view.y = c.size.h / 2 - (mid.y + 90) * 0.35; c.applyView();
  });
  await page.waitForTimeout(800);
}
if (arg('nocull', '')) await page.evaluate(() => { const c = window.__rsmps.graphCtl; c.size = { w: 1e7, h: 1e7 }; c.applyView(); }); // "before" numbers: a window so big nothing is skipped
await page.waitForTimeout(800);
console.log('cull', JSON.stringify(await page.evaluate(() => { const c = window.__rsmps.graphCtl; return { size: c.size, cull: c.getCull(), view: c.view, total: window.__rsmps.ed.level.nodes.length }; })));
console.log('mounted nodes', await page.evaluate(() => document.querySelectorAll('.rs-node').length), 'wires', await page.evaluate(() => document.querySelectorAll('.rs-wire__hit').length));

const cdp = await page.context().newCDPSession(page);
await cdp.send('Performance.enable');
const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
const results = {};
// PROFILE=<scenario name>: print the functions with the most own time (CPU profile)
async function profileReport({ profile }) {
  const self = new Map();
  const dt = profile.timeDeltas; const idIdx = new Map(profile.nodes.map((n) => [n.id, n]));
  profile.samples.forEach((id, i) => { const n = idIdx.get(id); const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(-2).join('/')}:${n.callFrame.lineNumber}`; self.set(k, (self.get(k) ?? 0) + (dt[i] ?? 0)); });
  // inclusive time of functions from the app's own files
  const parent = new Map(); for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const incl = new Map();
  profile.samples.forEach((id, i) => { const seen = new Set(); for (let x = id; x !== undefined; x = parent.get(x)) { const n = idIdx.get(x); if (!n.callFrame.url.includes('/src/')) continue; const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/src/')[1]?.split('?')[0]}:${n.callFrame.lineNumber}`; if (seen.has(k)) continue; seen.add(k); incl.set(k, (incl.get(k) ?? 0) + (dt[i] ?? 0)); } });
  console.log('--- inclusive (app files)\n' + [...incl].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${(v / 1000).toFixed(0).padStart(6)} ms  ${k}`).join('\n') + '\n--- self');
  console.log([...self].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${(v / 1000).toFixed(0).padStart(6)} ms  ${k}`).join('\n'));
}
async function measure(name, fn) {
  await page.waitForTimeout(400);
  const prof = process.env.PROFILE === name;
  if (prof) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.start'); }
  await page.evaluate(() => { window.__commits = { n: 0, ms: 0 }; window.__who = {}; });
  const m0 = await metrics();
  const t0 = Date.now();
  await fn();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const wall = Date.now() - t0;
  if (prof) await profileReport(await cdp.send('Profiler.stop'));
  const m1 = await metrics();
  const c = await page.evaluate(() => ({ ...window.__commits }));
  const d = (k) => Math.round((m1[k] - m0[k]) * 1000);
  results[name] = { commits: c.n, reactMs: Math.round(c.ms), scriptMs: d('ScriptDuration'), layoutMs: d('LayoutDuration'), styleMs: d('RecalcStyleDuration'), taskMs: d('TaskDuration'), wallMs: wall };
  console.log(name.padEnd(16), JSON.stringify(results[name]));
  if (process.env.WHO) console.log('   who:', JSON.stringify(Object.entries(await page.evaluate(() => window.__who)).sort((a, b) => b[1].ms - a[1].ms).slice(0, 8).map(([k, v]) => `${k} x${v.n} ${v.ms.toFixed(0)}ms`)));
}

// pan the view 60 frames (a wheel-free drag of the whole graph: the view moves 40 px a frame, diagonal)
await measure('pan-60', async () => {
  for (let i = 0; i < 60; i++) {
    await page.evaluate(() => { const c = window.__rsmps.graphCtl; c.view.x -= 40; c.view.y -= 12; c.applyView(); return new Promise((r) => requestAnimationFrame(r)); });
  }
});
await page.evaluate(() => { const c = window.__rsmps.graphCtl; c.view.x += 2400; c.view.y += 720; c.applyView(); });
await page.waitForTimeout(500);

// a) drag one node (a middle one) 60 moves
const box = await page.evaluate(() => {
  const els = [...document.querySelectorAll('.rs-node')];
  const el = els[Math.floor(els.length / 2)];
  const h = el.querySelector('[data-node-head]').getBoundingClientRect();
  return { x: h.x + h.width / 2, y: h.y + h.height / 2, id: el.dataset.nodeId };
});
await measure('drag-node-60', async () => {
  await page.mouse.move(box.x, box.y);
  await page.mouse.down();
  for (let i = 1; i <= 60; i++) {
    await page.mouse.move(box.x + i * 2, box.y + Math.sin(i / 6) * 20);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
  }
  await page.mouse.up();
});

// b) change one slider 60 times
const target = await page.evaluate(() => {
  const { ed, io } = window.__rsmps;
  for (const n of ed.level.nodes) {
    const def = io.registry.get(n.type);
    for (const [k, p] of Object.entries(def.params)) if (p.type === 'number' && typeof p.default === 'number' && p.min !== undefined && p.max !== undefined) return { id: n.id, key: k, min: p.min, max: p.max };
  }
});
await measure('slider-60', async () => {
  for (let i = 0; i < 60; i++) {
    await page.evaluate(([t, i]) => { window.__rsmps.ed.setParam(t.id, t.key, t.min + (t.max - t.min) * (i / 60)); return new Promise((r) => requestAnimationFrame(r)); }, [target, i]);
  }
});

// c) add a wire, 10 times (connect a free input to a source)
await measure('add-wire-x10', async () => {
  for (let i = 0; i < 10; i++) {
    await page.evaluate((i) => {
      const { ed, io } = window.__rsmps;
      const nodes = ed.level.nodes;
      const a = nodes[i * 3], b = nodes[nodes.length - 1 - i * 3];
      const def = io.registry.get(b.type);
      const port = Object.keys(def.inputs).slice(-1)[0];
      ed.connect({ node: a.id, port: 'image' }, { node: b.id, port });
      return new Promise((r) => requestAnimationFrame(r));
    }, i);
  }
});

// correctness: the wires drawn after all those edits must equal the wires of the same graph drawn from scratch in a fresh page
const drawn = () => [...document.querySelectorAll('.rs-wire__hit')].map((p) => p.dataset.edge + ' ' + p.getAttribute('d')).sort();
const before = await page.evaluate(drawn);
const doc = await page.evaluate(() => JSON.stringify(window.__rsmps.ed.level));
const page2 = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
await page2.goto(URL_);
await page2.waitForFunction(() => window.__rsmps && window.__rsmps.ed, null, { timeout: 120000 });
const view = await page.evaluate(() => ({ ...window.__rsmps.graphCtl.view }));
await page2.evaluate(([doc, view]) => { const { ed, graphCtl: c } = window.__rsmps; ed.loadGraph({ ...ed.level, ...JSON.parse(doc) }); Object.assign(c.view, view); c.needsFit = false; c.applyView(); }, [doc, view]);
await page2.waitForTimeout(2500);
await page2.evaluate((view) => { const c = window.__rsmps.graphCtl; Object.assign(c.view, view); c.needsFit = false; c.applyView(); }, view);
await page2.waitForTimeout(800);
const fresh = await page2.evaluate(drawn);
const bad = before.filter((d, i) => d !== fresh[i]).length;
for (let i = 0; i < before.length; i++) if (before[i] !== fresh[i]) console.log('  differs:', before[i].slice(0, 160), '\n      vs   ', (fresh[i] || '').slice(0, 160));
console.log('wire check: ' + before.length + ' wires, ' + bad + ' differ from a fresh draw' + (before.length !== fresh.length ? ' (COUNT DIFFERS ' + fresh.length + ')' : ''));
await page2.close();

if (SHOT) {
  await page.keyboard.press('Escape');
  await page.mouse.click(700, 700); // empty graph space: deselect
  await page.locator('[data-panel="graph"]').first().hover();
  await page.locator('button[title^="Frame all"]').first().click(); // the whole graph in view
  await page.waitForTimeout(800);
  await page.screenshot({ path: SHOT });
  console.log('screenshot', SHOT);
}
console.log('RESULT ' + JSON.stringify(results));
await browser.close();
