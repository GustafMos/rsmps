// Plays RSMPS projects in a real browser and prints what the player measured. Reads RSMPS only; uses a throw-away browser profile.
//   node measure.mjs --dist <QA build folder> --browser <exe> --out <folder> [--camera clip.y4m] [--seconds 12] [--size 1600x1000] a.json b.json@nodeType.param=value
// The build must be a QA build (VITE_RSMPS_QA=1 npx vite build --outDir <folder> --emptyOutDir). Needs playwright-core next to this file.
// AI models: a new profile has none. First run once with --setup --profile <folder>: a window opens, download the models in Plugins, AI models,
// close the window. Then measure with the same --profile (and the same --port, because the browser files models under the address).
// Read the picture size next to the fps: the player shrinks its picture to keep up, so 30 fps at quarter size is not 30 fps.
// Each project runs twice: normal (this is the fps to report) and with "Include graphics card time" (this is the per-node table).
import http from 'node:http';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, normalize } from 'node:path';
import { createRequire } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright-core');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const dist = opt('dist'), exe = opt('browser'), out = opt('out', 'results'), camera = opt('camera');
const seconds = Number(opt('seconds', 12));
const [width, height] = opt('size', '1600x1000').split('x').map(Number);
const profile = opt('profile') ?? mkdtempSync(join(tmpdir(), 'rsmps-measure-'));
const port = Number(opt('port', 5199));
const has = (name) => args.includes(`--${name}`) && !!args.splice(args.indexOf(`--${name}`), 1);
const headless = has('headless'), setup = has('setup');
const extra = (opt('flags', '') || '').split(' ').filter(Boolean);
mkdirSync(out, { recursive: true });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((q, r) => {
  const rel = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/^([/\\]|\.\.)+/, '');
  const file = join(dist, rel || 'index.html');
  if (!existsSync(file) || !statSync(file).isFile()) return r.writeHead(404).end();
  r.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(r);
});
await new Promise((ok) => server.listen(port, '127.0.0.1', ok));

const ctx = await chromium.launchPersistentContext(profile, {
  chromiumSandbox: true, // Playwright starts the browser with --no-sandbox otherwise
  executablePath: exe,
  headless,
  viewport: { width, height },
  permissions: ['camera', 'microphone'],
  args: ['--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', ...(camera ? ['--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${camera}`] : []), ...extra],
});
if (setup) {
  await (ctx.pages()[0] ?? (await ctx.newPage())).goto(`http://127.0.0.1:${port}/`);
  await new Promise((ok) => ctx.on('close', ok));
  process.exit(0);
}
// Never leave a window behind, also when a run is stopped half-way.
let closing = false;
const quit = async (code) => {
  if (closing) return;
  closing = true;
  await Promise.race([ctx.close().catch(() => {}), new Promise((ok) => setTimeout(ok, 5000))]);
  server.close();
  process.exit(code);
};
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) process.on(sig, () => void quit(130));
process.on('uncaughtException', (e) => (console.error(e), void quit(1)));
process.on('unhandledRejection', (e) => (console.error(e), void quit(1)));
// The browser opens with one blank tab: use that one for every project instead of adding tabs.
const page = ctx.pages()[0] ?? (await ctx.newPage());
let consoleLines = [];
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && consoleLines.push(m.text().slice(0, 300)));
const rows = [];
for (const spec of args) {
  const [file, ...sets] = spec.split('@');
  const graph = JSON.parse(readFileSync(file, 'utf8'));
  for (const s of sets) {
    const [, type, key, raw] = /^([^.]+)\.([^=]+)=(.*)$/.exec(s);
    const hit = graph.nodes.filter((n) => n.type === type);
    if (!hit.length) throw new Error(`${file}: no node of type ${type}`);
    let value = raw;
    try { value = JSON.parse(raw); } catch { /* plain text */ }
    for (const n of hit) n.params = { ...n.params, [key]: value };
  }
  const label = [basename(file, '.json'), ...sets].join(' ');
  consoleLines = [];
  try {
    await page.goto(`http://127.0.0.1:${port}/`);
    const ready = () => page.waitForFunction(() => !!window.__rsmpsIo && !!window.__rsmps, null, { timeout: 60000 });
    await ready();
    await page.evaluate(async (g) => {
      const { projects } = window.__rsmpsIo;
      const open = await projects.listOpen();
      const p = await projects.createProject(g, g.name);
      for (const o of open) await projects.closeProject(o.id);
      await projects.setActive(p.id);
      await projects.saveProject(p.id, g);
      await projects.flush();
    }, graph);
    await page.reload();
    await ready();
    await page.waitForFunction(() => !!window.__rsmpsIo.player.getState().imageSize, null, { timeout: 90000 });
    await page.waitForTimeout(500);
    const keep = page.getByRole('button', { name: 'Keep as it was' }); // old projects ask once whether to convert
    if (await keep.count()) await keep.first().click();
    const pass = (gpu) => page.evaluate(async ([gpu, seconds]) => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const { player } = window.__rsmpsIo;
      player.setPerf(true);
      player.setMeasureGpu(gpu);
      player.play();
      await wait(3000); // shaders compile and models load here
      const got = [];
      for (let i = 0; i < seconds; i += 2) { await wait(2000); got.push(player.perfSnapshot()); }
      const errors = [...player.getState().errors.values()].map(String);
      player.pause();
      player.setMeasureGpu(false);
      const nodes = window.__rsmps.ed.state.graph.nodes;
      const name = (id) => nodes.find((n) => n.id === id)?.type ?? id;
      const mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
      const last = got.at(-1);
      return { fps: mid(got.map((s) => s.window.shownPerSecond)), slowest: Math.min(...got.map((s) => s.window.shownPerSecond)), wanted: last.projectFps, evalMs: mid(got.map((s) => s.window.evalAvg)), p95: mid(got.map((s) => s.window.evalP95)), gapMs: last.longestGapMs, skipped: last.skipped, savedShare: last.window.cachedShare, rendered: last.rendered, full: last.full, gpu: last.gpuName, nodes: last.window.nodeAvg.slice(0, 15).map((n) => [name(n.id), Math.round(n.ms * 100) / 100]), errors };
    }, [gpu, seconds]);
    const normal = await pass(false);
    await page.waitForTimeout(6000); // paused: a raytraced picture sharpens now, and the node faces carry its report line
    const faces = await page.evaluate(() => [...document.querySelectorAll('[data-node-id]')].map((e) => e.innerText.replace(/\s+/g, ' ')));
    const says = faces.join(' ').match(/Raytraced · [^A-Z]*|[^.·]*on the GPU|via the processor, slower|On the CPU, slow|Quick guess[^.]*|Showing a quick guess/g) ?? [];
    await page.screenshot({ path: join(out, `${label.replace(/[^\w.=-]+/g, '_')}.png`) });
    const gpu = await pass(true);
    rows.push({ label, normal, gpu, says, faces, console: [...new Set(consoleLines)].slice(0, 20) });
    const r = normal;
    console.log(`${label}: ${r.fps.toFixed(1)} of ${r.wanted} fps (lowest ${r.slowest.toFixed(1)}), ${r.evalMs.toFixed(1)} ms page, longest gap ${Math.round(r.gapMs)} ms, saved frames ${Math.round(r.savedShare * 100)}%, ${r.rendered?.width}x${r.rendered?.height} of ${r.full?.width}x${r.full?.height}, ${r.gpu}\n  ${gpu.nodes.slice(0, 6).map(([n, ms]) => `${n} ${ms}`).join(', ')}${says.length ? `\n  node says: ${[...new Set(says)].join(' | ')}` : ''}${r.errors.length ? `\n  ERRORS ${r.errors.join(' | ')}` : ''}`);
  } catch (e) {
    rows.push({ label, failed: String(e), console: consoleLines.slice(0, 20) });
    console.log(`${label}: FAILED ${String(e).split('\n')[0]}`);
  }
  writeFileSync(join(out, 'results.json'), JSON.stringify(rows, null, 1));
}
await quit(0);
