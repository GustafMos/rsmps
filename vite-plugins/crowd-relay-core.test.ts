// @vitest-environment node
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createCrowdRelay, type CrowdRelay } from './crowd-relay-core';

let server: Server | null = null;
let relay: CrowdRelay | null = null;
afterEach(async () => {
  relay?.close();
  await new Promise<void>((ok) => (server ? server.close(() => ok()) : ok()));
  server?.closeAllConnections?.();
  server = relay = null;
});

async function start(builtIn: boolean): Promise<string> {
  relay = createCrowdRelay({ builtIn, version: '1.2.3', readPage: async (page) => `<html>${page}</html>` });
  server = createServer((req, res) => {
    if (!relay!.handle(req, res)) {
      res.writeHead(404);
      res.end('nope');
    }
  });
  server.on('upgrade', (req, socket, head) => relay!.upgrade(req, socket, head) || socket.destroy());
  await new Promise<void>((ok) => server!.listen(0, '127.0.0.1', ok));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
const post = (base: string, body: unknown) => fetch(`${base}/api/rooms`, { method: 'POST', body: JSON.stringify(body) });

describe('crowd relay core', () => {
  it('health: built-in says so and supports the wall', async () => {
    const base = await start(true);
    expect(await (await fetch(`${base}/api/health`)).json()).toEqual({ ok: true, version: '1.2.3', features: ['wall'], turn: false, builtIn: true });
  });
  it('health: the dev stand-in does not say built-in', async () => {
    const base = await start(false);
    expect(await (await fetch(`${base}/api/health`)).json()).toEqual({ ok: true, version: '1.2.3', features: ['wall'], turn: false });
  });
  it('makes rooms of both kinds, rejects bad input', async () => {
    const base = await start(true);
    const a = await (await post(base, { title: 'x' })).json();
    expect(a).toMatchObject({ kind: 'cameras' });
    expect(a.room).toMatch(/^[A-Z0-9]+$/i);
    expect(a.key).toHaveLength(32);
    expect((await (await post(base, { kind: 'wall' })).json()).kind).toBe('wall');
    expect((await post(base, { kind: 'nope' })).status).toBe(400);
    expect((await post(base, 'not json')).status).toBe(200); // a JSON string is not an object: ignored like the Worker does
    expect((await fetch(`${base}/api/rooms`, { method: 'POST', body: '{' })).status).toBe(400);
    expect((await fetch(`${base}/api/rooms`, { method: 'POST', body: 'x'.repeat(5000) }).catch(() => ({ status: 413 }))).status).toBe(413);
    expect(relay!.stats()).toMatchObject({ rooms: 3, operators: 0 });
  });
  it('ice: STUN only for the built-in relay, none for the dev stand-in; needs a room code', async () => {
    let base = await start(true);
    const { room } = await (await post(base, {})).json();
    const ice = await (await fetch(`${base}/api/ice?room=${room}&turn=1`)).json();
    expect(ice).toEqual({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }], turn: false });
    expect((await fetch(`${base}/api/ice?room=bad!`)).status).toBe(400);
    relay!.close();
    await new Promise<void>((ok) => server!.close(() => ok()));
    base = await start(false);
    const r2 = (await (await post(base, {})).json()).room;
    expect((await (await fetch(`${base}/api/ice?room=${r2}`)).json()).iceServers).toEqual([]);
  });
  it('serves the two pages and answers nothing else', async () => {
    const base = await start(true);
    expect(await (await fetch(`${base}/j/ABCDEFGH`)).text()).toBe('<html>join</html>');
    expect(await (await fetch(`${base}/w/ABCDEFGH`)).text()).toBe('<html>wall</html>');
    expect((await fetch(`${base}/etc/passwd`)).status).toBe(404);
    expect(await (await fetch(`${base}/etc/passwd`)).text()).toBe('nope'); // not the relay's: handle() returned false
    expect((await fetch(`${base}/api/unknown`)).status).toBe(404);
    expect((await fetch(`${base}/api/rooms`, { method: 'OPTIONS' })).status).toBe(204);
  });
  it('operator socket: wrong room is refused, the right key is let in', async () => {
    const base = await start(true);
    const { room, key } = await (await post(base, {})).json();
    const ws = base.replace('http', 'ws');
    const closed = await new Promise<number>((ok) => {
      const s = new WebSocket(`${ws}/api/rooms/NOPE1234/ws?role=op`);
      s.on('close', (c) => ok(c));
    });
    expect(closed).toBeGreaterThanOrEqual(4000);
    const got = await new Promise<string>((ok) => {
      const s = new WebSocket(`${ws}/api/rooms/${room}/ws?role=op`);
      s.on('open', () => s.send(JSON.stringify({ t: 'auth', key })));
      s.on('message', (d) => {
        ok(d.toString());
        s.close();
      });
    });
    expect(JSON.parse(got).t).toBeTypeOf('string');
    expect(relay!.upgrade({ url: '/__rsmps/phone-ws' } as never, {} as never, Buffer.alloc(0))).toBe(false);
  });
});
