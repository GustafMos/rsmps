// --smoke-assistant (main.mjs): the AI assistant connection over real HTTP. It saves a project, a picture and a clip into a new
// temporary folder, drawn by the app's own hidden window, and tries to write outside that folder.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

const freePort = () =>
  new Promise((ok) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });

/** Width, height and whether the picture is one flat colour (an 8-bit PNG, unfiltered just far enough to tell). */
export function pngFacts(png) {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const channels = png[25] === 6 ? 4 : 3;
  const parts = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  }
  const data = inflateSync(Buffer.concat(parts));
  const row = width * channels;
  let before = Buffer.alloc(row);
  let first = null;
  let flat = true;
  for (let y = 0; y < height && flat; y++) {
    const filter = data[y * (row + 1)];
    const line = Buffer.from(data.subarray(y * (row + 1) + 1, (y + 1) * (row + 1)));
    for (let x = 0; x < row; x++) {
      const a = x >= channels ? line[x - channels] : 0;
      const b = before[x];
      const c = x >= channels ? before[x - channels] : 0;
      const paeth = () => {
        const p = a + b - c;
        const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
        return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      };
      line[x] += filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : filter === 4 ? paeth() : 0;
    }
    first ??= line.subarray(0, 3).toString('hex');
    for (let x = 0; x < row && flat; x += channels) flat = line.subarray(x, x + 3).toString('hex') === first;
    before = line;
  }
  return { width, height, flat };
}

/** `out`: copy the files that were made there. */
export async function runAssistantSmoke(mcp, { out } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'rsmps-assistant-'));
  const folder = join(base, 'folder');
  mkdirSync(folder);
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok: !!ok, ...(detail === undefined ? {} : { detail }) });
  try {
    mcp.setFolder(folder);
    await mcp.setSettings({ port: await freePort() });
    const info = await mcp.start();
    check('the server is on and can draw', info.state === 'on' && info.draws, info);
    let id = 0;
    const tool = async (name, args) => {
      const res = await fetch(info.url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }) });
      const { result, error } = await res.json();
      const content = result?.content ?? [];
      return { error: !!error || !!result?.isError, text: error?.message ?? content.filter((c) => c.type === 'text').map((c) => c.text).join('\n'), images: content.filter((c) => c.type === 'image').map((c) => Buffer.from(c.data, 'base64')) };
    };
    const graph = { nodes: [{ id: 'title', type: 'text', params: { text: 'TITLE' } }, { id: 'out', type: 'image-out' }], wires: ['title.image -> out.image'] };

    const built = await tool('build_graph', { ...graph, save_to: 'card' });
    check('build_graph saves the project', !built.error && existsSync(join(folder, 'card.rsmps.json')), built.text.slice(-200));

    const drawn = await tool('render_picture', { graph: 'card.rsmps.json', save_to: 'card', size: 1280 });
    const card = join(folder, 'card.png');
    const facts = existsSync(card) ? pngFacts(readFileSync(card)) : null;
    check('render_picture saves a 1280x720 picture', !drawn.error && facts?.width === 1280 && facts?.height === 720, { facts, text: drawn.text });
    check('the picture is not one flat colour', facts && !facts.flat);
    check('a picture comes back inline', drawn.images.length === 1);

    const big = await tool('render_picture', { graph: 'card.rsmps.json', save_to: 'big', size: 1920 });
    const inline = big.images[0] ? pngFacts(big.images[0]) : null;
    const saved = existsSync(join(folder, 'big.png')) ? pngFacts(readFileSync(join(folder, 'big.png'))) : null;
    check('a large picture is saved whole and answered small', saved?.width === 1920 && inline?.width === 1024, { saved, inline, text: big.text });

    const started = await tool('render_picture', { graph: 'card.rsmps.json', save_to: 'card', clip: { seconds: 1, fps: 24, size: 640 } });
    const job = Number(/Job (\d+)/.exec(started.text)?.[1]);
    let said = started;
    for (let i = 0; job && i < 10; i++) {
      said = await tool('render_picture', { job });
      if (said.error || !/Still going/.test(said.text)) break;
    }
    const video = ['card.mp4', 'card.webm'].map((f) => join(folder, f)).find((f) => existsSync(f));
    const size = video ? statSync(video).size : 0;
    const head = video && size > 12 ? readFileSync(video).subarray(0, 12) : Buffer.alloc(12);
    check('a 1 s clip is saved as a video', size > 0 && (head.toString('latin1', 4, 8) === 'ftyp' || head.readUInt32BE(0) === 0x1a45dfa3), { video, size, text: said.text });
    check('the clip comes back with its sheet of stills', said.images.length === 1);

    const up = await tool('render_picture', { graph: 'card.rsmps.json', save_to: '../x' });
    const abs = await tool('build_graph', { ...graph, save_to: join(base, 'away') });
    check('save_to outside the folder is refused', /Not saved/.test(up.text) && /could not be saved/.test(abs.text), { up: up.text, abs: abs.text.slice(-300) });
    check('nothing appeared outside the folder', readdirSync(base).join() === 'folder', readdirSync(base));
    check('no half-written files are left', !readdirSync(folder).some((f) => f.endsWith('.part')), readdirSync(folder));

    if (out) {
      mkdirSync(out, { recursive: true });
      for (const f of readdirSync(folder)) copyFileSync(join(folder, f), join(out, f));
    }
  } catch (err) {
    check('the smoke ran to its end', false, String(err?.stack ?? err));
  } finally {
    await mcp.stop();
    mcp.setFolder('');
    rmSync(base, { recursive: true, force: true });
  }
  const failed = checks.filter((c) => !c.ok).map((c) => c.name);
  return { ok: !failed.length, failed, checks };
}
