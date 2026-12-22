/**
 * Pictures of the node presets for the Presets browser: one scene (rounded cube beside a ball, studio sky, three lights), rendered
 * headless, to public/presets/<kind>/<id>.webp (192 px, under 12 KB).
 *
 *   VK_ICD_FILENAMES=... node scripts/preset-thumbs.mjs [id ...]        all presets, or the named ones
 *   node scripts/preset-thumbs.mjs --size 512 --png <dir> [id ...]       big PNGs for judging, nothing in public/
 *   node scripts/preset-thumbs.mjs --sheet <file.png> [id ...]           a labelled contact sheet of 512 px pictures
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { createServer } from 'vite';

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? null : argv.splice(i, 2)[1]; };
const png = opt('png');
const sheet = opt('sheet');
const size = Number(opt('size') ?? (png || sheet ? 512 : 384));
const root = new URL('..', import.meta.url).pathname;

const vite = await createServer({ root, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] } });
const { listPresets, presetGroup } = await vite.ssrLoadModule('/src/engine/presets/index.ts');
const { createRegistry } = await vite.ssrLoadModule('/src/cli/nodes.ts');
const { createPictureRenderer } = await vite.ssrLoadModule('/src/cli/picture.ts');
const { createGraph } = await vite.ssrLoadModule('/src/engine/graph.ts');
const { defaultParams } = await vite.ssrLoadModule('/src/engine/engine.ts');

const registry = createRegistry();
const render = createPictureRenderer(registry, { limitMs: 300000 });

/** The one scene, scaled so that the cube is `t` scene units wide (the material keeps its real size). */
function scene(preset) {
  const t = preset.thumb ?? 0.8;
  const k = t / 1.1;
  const n = (id, type, params = {}) => ({ id, type, x: 0, y: 0, params: { ...defaultParams(registry.get(type)), ...params } });
  const nodes = [
    { ...presetGroup(preset, registry), id: 'mat' },
    n('cube', 'object-3d', { shape: 'cube', bevel: 0.18, rotX: 0, rotY: 28, objectScale: k, posX: -0.68 * k, posY: 0 }),
    n('ball', 'object-3d', { shape: 'sphere', rotX: 0, rotY: 20, objectScale: 0.6 * k, posX: 0.68 * k, posY: 0.02 * k, posZ: -0.1 * k }),
    n('sky', 'sky', { sky: 'studio' }),
    n('cam', 'camera', { rig: 'orbit', azimuth: -6, elevation: 17, distance: Math.min(60, 5.45 * k), fov: 30 }),
    n('fill', 'light-3d', { kind: 'sun', posX: 3, posY: 0.6, posZ: -1.5, brightness: 0.4, color: [0.8, 0.87, 1, 1], shadows: false }),
    n('rim', 'light-3d', { kind: 'sun', posX: 1, posY: 2.2, posZ: 3, brightness: 1.2, color: [1, 0.96, 0.9, 1], shadows: false }),
    n('s', 'scene-3d', { lightAzimuth: -42, lightElevation: 38, sun: 0.75, shadows: true }),
    n('out', 'image-out'),
  ];
  const w = (from, fp, to, tp) => ({ id: `${from}-${to}-${tp}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
  const edges = [
    w('mat', 'out1', 'cube', 'material'), w('mat', 'out1', 'ball', 'material'),
    w('cube', 'model', 's', 'models'), w('ball', 'model', 's', 'models'), w('fill', 'light', 's', 'lights'), w('rim', 'light', 's', 'lights'),
    w('cam', 'camera', 's', 'camera'), w('sky', 'sky', 's', 'sky'), w('s', 'image', 'out', 'image'),
  ];
  if (preset.backdrop) {
    nodes.push(
      n('stripes', 'texture-tiles', { layout: 'stack', columns: 9, rows: 9, gap: 0.12, size: '512' }),
      n('wallmat', 'material', { model: 'physical', baseColor: [0.62, 0.6, 0.56, 1], roughness: 0.9, mapScale: 1 / (2.6 * k) }),
      n('wall', 'object-3d', { shape: 'plane', rotX: 90, rotY: 0, objectScale: 3 * k, posY: 0, posZ: 1.4 * k }),
    );
    edges.push(w('stripes', 'image', 'wallmat', 'colorMap'), w('wallmat', 'material', 'wall', 'material'), w('wall', 'model', 's', 'models'));
  }
  const base = createGraph('thumb');
  return { ...base, project: { ...base.project, width: 1000, height: 1000, loop: false }, nodes, edges };
}

const ids = argv;
const presets = listPresets().filter((p) => !ids.length || ids.includes(p.id));
const cells = [];
let failed = 0;
for (const p of presets) {
  try {
    const pic = await render(scene(p), { size, quality: 'good' });
    for (const w of pic.warnings) console.log(`${p.id}: ${w}`);
    if (png) {
      mkdirSync(png, { recursive: true });
      writeFileSync(`${png}/${p.id}.png`, pic.png);
    } else if (sheet) cells.push({ p, png: Buffer.from(pic.png) });
    else {
      const dir = `${root}public/presets/${p.kind}`;
      mkdirSync(dir, { recursive: true });
      let out;
      for (let quality = 82; quality >= 30; quality -= 8) {
        out = await sharp(pic.png).resize(192, 192).webp({ quality, effort: 6 }).toBuffer();
        if (out.length < 12 * 1024) break;
      }
      writeFileSync(`${dir}/${p.id}.webp`, out);
      console.log(`${p.id} ${(out.length / 1024).toFixed(1)} KB`);
    }
  } catch (err) {
    failed++;
    console.log(`${p.id} FAILED: ${err.message}`);
  }
}
if (sheet && cells.length) {
  const cols = Math.min(6, cells.length);
  const H = size + 34;
  const parts = cells.flatMap(({ p, png: buf }, i) => {
    const left = (i % cols) * size;
    const top = Math.floor(i / cols) * H;
    const label = `<svg width="${size}" height="34"><text x="${size / 2}" y="24" font-family="sans-serif" font-size="22" fill="#eee" text-anchor="middle">${p.title}</text></svg>`;
    return [{ input: buf, left, top }, { input: Buffer.from(label), left, top: top + size }];
  });
  await sharp({ create: { width: cols * size, height: Math.ceil(cells.length / cols) * H, channels: 3, background: '#18181a' } }).composite(parts).png().toFile(sheet);
  console.log(sheet);
}
await vite.close();
process.exit(failed ? 1 : 0);
