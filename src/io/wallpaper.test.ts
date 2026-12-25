import { describe, expect, it } from 'vitest';
import { onWallpaperChange, setWallpaper, stopWallpaper, wallpaperState } from './wallpaper';
import type { GameFile } from './web-game';

const game = { v: 1, title: 'Sky', graph: { nodes: [], edges: [] }, output: 'o', assets: [] } as unknown as GameFile;

function fake(answers: (url: string) => { status?: number; body: unknown }) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  return {
    calls,
    desktop: true,
    fetch: async (url: string, init?: RequestInit) => {
      calls.push({ url: url.replace('app://rsmps/__rsmps/', ''), method: init?.method ?? 'GET', body: init?.body });
      const a = answers(url);
      return new Response(JSON.stringify(a.body), { status: a.status ?? 200 });
    },
  };
}

describe('wallpaper client', () => {
  it('asks nothing in the web version', async () => {
    const env = { ...fake(() => ({ body: {} })), desktop: false };
    expect(await wallpaperState(env)).toBe(null);
    expect(env.calls).toEqual([]);
  });

  it('reads the state', async () => {
    const env = fake(() => ({ body: { available: true, running: true, title: 'Sky', state: 'paused', reason: 'user' } }));
    expect(await wallpaperState(env)).toEqual({ available: true, running: true, title: 'Sky', state: 'paused', reason: 'user', message: '' });
    expect(await wallpaperState(fake(() => ({ status: 404, body: null })))).toBe(null);
  });

  it('uploads the media, then game.json, then commits', async () => {
    const env = fake((url) => ({ body: url.endsWith('begin') ? { id: 'abc' } : { ok: true } }));
    let told = 0;
    const off = onWallpaperChange(() => told++);
    await setWallpaper(game, { 'media/a.png': new Uint8Array([1]) }, env);
    off();
    expect(env.calls.map((c) => `${c.method} ${c.url}`)).toEqual(['POST wallpaper/begin', 'POST wallpaper/file?id=abc&path=media%2Fa.png', 'POST wallpaper/file?id=abc&path=game.json', 'POST wallpaper/commit']);
    expect(env.calls[0]!.body).toBe('{"title":"Sky"}');
    expect(env.calls.slice(1, 3).every((c) => c.body instanceof Blob)).toBe(true); // large bare arrays crash Electron
    expect(told).toBe(1);
  });

  it('passes on the desktop app’s words when something fails', async () => {
    const env = fake((url) => (url.endsWith('begin') ? { body: { id: 'abc' } } : { status: 413, body: { error: 'Too large.' } }));
    await expect(setWallpaper(game, { 'media/a.png': new Uint8Array([1]) }, env)).rejects.toThrow('Too large.');
    expect(env.calls).toHaveLength(2); // nothing is committed
    await expect(stopWallpaper(fake(() => ({ status: 400, body: { error: 'No.' } })))).rejects.toThrow('No.');
  });
});
