import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createMcpService, folderProblem } from './index.mjs';

const dir = mkdtempSync(join(tmpdir(), 'rsmps-mcp-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const freePort = () =>
  new Promise((ok) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });
// node:http, not fetch: fetch will not let a test set the Host header
const post = (port, body, headers = {}) =>
  new Promise((ok, fail) => {
    const data = JSON.stringify(body);
    const req = request({ host: '127.0.0.1', port, path: '/mcp', method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers } }, (res) => {
      let t = '';
      res.on('data', (c) => (t += c));
      res.on('end', () => ok({ status: res.statusCode, json: () => JSON.parse(t) }));
    });
    req.on('error', fail);
    req.end(data);
  });
const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } } };

describe('desktop MCP service', () => {
  it('serves tools, refuses bad Host and browser Origin, and frees the port on stop', async () => {
    const svc = createMcpService({ userData: dir });
    const port = await freePort();
    await expect(svc.setSettings({ port: 80 })).rejects.toThrow(/1024/);
    await svc.setSettings({ port });
    const i = await svc.start();
    expect(i.state).toBe('on');
    expect(i.url).toBe(`http://127.0.0.1:${port}/mcp`);

    expect((await post(port, init)).status).toBe(200);
    const list = await post(port, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect(((list.json()).result.tools ?? []).length).toBeGreaterThan(0);

    expect((await post(port, init, { host: 'evil.example' })).status).toBe(403);
    expect((await post(port, init, { origin: 'https://evil.example' })).status).toBe(403);
    // a sandboxed frame of a web page
    expect((await post(port, init, { origin: 'null' })).status).toBe(403);
    expect((await post(port, init, { 'sec-fetch-site': 'none' })).status).toBe(403);
    expect((await post(port, init, { 'sec-fetch-site': 'same-origin' })).status).toBe(403);
    expect((await post(port, init, { 'content-type': 'text/plain' })).status).toBe(403);
    expect((await post(port, init, { 'content-type': 'application/json; charset=utf-8' })).status).toBe(200);

    const busy = createMcpService({ userData: mkdtempSync(join(dir, 'b')) });
    await busy.setSettings({ port });
    const b = await busy.start();
    expect(b.state).toBe('error');
    expect(b.error).toMatch(/in use by another program/);

    await svc.stop();
    expect(svc.info().state).toBe('off');
    await expect(post(port, init)).rejects.toThrow();
    const again = await busy.start();
    expect(again.state).toBe('on');
    await busy.stop();
  });

  it('saves only in the folder chosen here, which settings cannot set', async () => {
    const userData = mkdtempSync(join(dir, 'u'));
    const folder = mkdtempSync(join(dir, 'f'));
    const svc = createMcpService({ userData });
    expect(svc.info()).toMatchObject({ folder: '', draws: false });
    await svc.setSettings({ folder });
    expect(svc.info().folder).toBe('');
    expect(() => svc.setFolder('relative')).toThrow(/not a folder/);
    expect(() => svc.setFolder(join(dir, 'nothing-here'))).toThrow(/cannot be opened/);
    expect(() => svc.setFolder(userData)).toThrow(/RSMPS itself/);
    expect(() => svc.setFolder(dir)).toThrow(/RSMPS itself/);
    mkdirSync(join(userData, 'inner'));
    expect(() => svc.setFolder(join(userData, 'inner'))).toThrow(/RSMPS itself/);
    expect(svc.setFolder(folder).folder).toBe(folder);
    expect(createMcpService({ userData }).info().folder).toBe(folder);
    expect(svc.setFolder('').folder).toBe('');
    writeFileSync(join(userData, 'mcp-settings.json'), JSON.stringify({ folder: 5, port: 5000 }));
    expect(createMcpService({ userData }).info()).toMatchObject({ folder: '', port: 5000 });
    expect(JSON.parse(readFileSync(join(userData, 'mcp-settings.json'), 'utf8')).folder).toBe(5);
  });

  it('clears old temporary files from a folder when it is opened for use', async () => {
    const folder = mkdtempSync(join(dir, 'f'));
    const left = join(folder, '.rsmps-0123456789abcdef.part');
    const leave = () => {
      writeFileSync(left, 'x');
      const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
      utimesSync(left, old, old);
    };
    const gone = () => expect.poll(() => existsSync(left)).toBe(false);
    const svc = createMcpService({ userData: mkdtempSync(join(dir, 'u')) });
    leave();
    svc.setFolder(folder);
    await gone();
    leave();
    await svc.setSettings({ port: await freePort() });
    await svc.start();
    await gone();
    await svc.stop();
  });

  it('refuses whole drives, the home folder, the app folders and Windows system folders', () => {
    const o = { home: '/home/ann', protect: ['/home/ann/.config/rsmps', '/opt/RSMPS'], platform: 'linux', env: {} };
    for (const bad of ['/', '/home/ann', '/home', '/home/ann/.config', '/home/ann/.config/rsmps/x', '/opt/RSMPS/resources', '/opt']) expect(folderProblem(bad, o), bad).toBeTruthy();
    for (const good of ['/home/ann/Documents', '/home/ann/Documents/cards', '/opt/RSMPS-work']) expect(folderProblem(good, o), good).toBeNull();
    const win = { home: 'C:\\Users\\Ann', protect: ['C:\\Users\\Ann\\AppData\\Roaming\\RSMPS'], platform: 'win32', env: { WINDIR: 'C:\\Windows', ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)' } };
    for (const bad of ['C:\\', 'D:\\', 'c:\\users\\ann', 'C:\\Users', 'C:\\windows\\System32', 'C:\\Program Files\\x', 'C:\\Program Files (x86)']) expect(folderProblem(bad, win), bad).toBeTruthy();
    for (const good of ['C:\\Users\\Ann\\Documents', 'D:\\cards']) expect(folderProblem(good, win), good).toBeNull();
  });

  it('offers media only with a folder chosen, and hands its files to the drawing windows', async () => {
    const folder = mkdtempSync(join(dir, 'f'));
    writeFileSync(join(folder, 'a.png'), 'PNG');
    writeFileSync(join(dir, 'secret.png'), 'PNG');
    const drawn = [];
    const draw = {
      picture: async (graph, opts, media) => {
        drawn.push(media);
        return { png: new Uint8Array([1]), width: 1, height: 1, warnings: [] };
      },
      clip: async () => ({ words: '', ext: '.mp4' }),
      site: async () => ({ programBytes: 0, baked: [], notes: [] }),
    };
    const svc = createMcpService({ userData: mkdtempSync(join(dir, 'u')), draw, shot: { shoot: async () => ({ pngs: [], log: '' }) } });
    const port = await freePort();
    await svc.setSettings({ port });
    await svc.start();
    const rpc = async (method, params) => (await post(port, { jsonrpc: '2.0', id: 2, method, params })).json().result;
    const tools = async () => (await rpc('tools/list')).tools;
    const graph = { nodes: [{ id: 'm', type: 'media-in' }, { id: 'o', type: 'image-out' }], wires: ['m.image -> o.image'] };
    const render = (media) => rpc('tools/call', { name: 'render_picture', arguments: { graph, media } });
    try {
      expect((await tools()).map((t) => t.name)).toEqual(expect.arrayContaining(['export_website', 'screenshot_website']));
      const has = async () => (await tools()).some((t) => t.inputSchema.properties?.media);
      expect(await has()).toBe(false);
      // (a media input sent anyway is not one the server has)
      await render({ m: [join(folder, 'a.png')] });
      expect(drawn.pop()).toEqual([]);
      svc.setFolder(folder);
      expect(await has()).toBe(true);
      await render({ m: ['a.png'] });
      expect(drawn.pop().map((m) => m.name)).toEqual(['a.png']);
      const no = await render({ m: ['../secret.png'] });
      expect(no.isError).toBe(true);
      expect(no.content[0].text).toContain('".." is not used');
      expect(drawn).toEqual([]);
    } finally {
      await svc.stop();
    }
  });
});
