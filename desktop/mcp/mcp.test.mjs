import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createMcpService } from './index.mjs';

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
});
