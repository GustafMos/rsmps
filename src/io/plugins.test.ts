import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { Registry } from '../engine/define';
import { validateGraph } from '../engine/graph';
import { registerBuiltins } from '../engine/nodes';
import { GRACE_MS, type FetchLike } from './licence';
import { PluginHost, parseProjectPlugins, pluginRefsFor, withPluginRefs } from './plugin-host';
import { PluginManagerImpl, type PluginStore } from './plugins';

const EXAMPLE = join(__dirname, '../../examples/plugin-pack');
const T0 = 1_800_000_000_000;

/** Zip a folder like scripts/plugin-pack.mjs does. */
function zipFolder(dir: string): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else files[relative(dir, full).split(sep).join('/')] = new Uint8Array(readFileSync(full));
    }
  };
  walk(dir);
  return zipSync(files);
}
const fileOf = (name: string, bytes: Uint8Array | string) => new File([typeof bytes === 'string' ? bytes : (bytes as BlobPart)], name);
const loadModule = (text: string) => import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`) as Promise<Record<string, unknown>>;
const memoryStore = (): PluginStore & { map: Map<string, never> } => {
  const map = new Map<string, never>();
  return { map, all: async () => [...map.values()], get: async (k) => map.get(k), put: async (k, v) => void map.set(k, v as never), delete: async (k) => void map.delete(k) };
};
function setup(extra: { fetch?: FetchLike; now?: () => number; store?: ReturnType<typeof memoryStore> } = {}) {
  const registry = new Registry();
  registerBuiltins(registry);
  const host = new PluginHost();
  const store = extra.store ?? memoryStore();
  const mgr = new PluginManagerImpl(registry, { store, loadModule, host, appVersion: '0.90.0-beta.37', now: extra.now ?? (() => T0), fetch: extra.fetch });
  return { registry, host, store, mgr };
}
const pack = (manifest: Record<string, unknown>, main: string, assets: Record<string, string> = {}) =>
  zipSync({
    'plugin.json': strToU8(JSON.stringify({ format: 2, id: 'tabletop', name: 'Tabletop', version: '1.0.0', author: 'RSMPS', description: 'Maps', minApp: '0.90.0', entry: 'main.js', ...manifest })),
    'main.js': strToU8(main),
    ...Object.fromEntries(Object.entries(assets).map(([k, v]) => [`assets/${k}`, strToU8(v)])),
  });
const NODE = (id: string) => `{ id: '${id}', title: 'T', category: 'filter', description: 'd', inputs: {}, outputs: { image: { type: 'image' } }, params: {}, render() { return {}; } }`;
const LICENCED = { licence: { kind: 'gumroad', productId: 'prod==', buyUrl: 'https://shop.example.com/l/tabletop' } };
const MAIN_OK = `export default function register(api) { api.nodes.define(${NODE('tabletop/token')}); }`;
const goodReply: FetchLike = async () => ({ status: 200, json: async () => ({ success: true, uses: 1, purchase: { email: 'maria@example.com' } }) });
const down: FetchLike = async () => { throw new TypeError('offline'); };

describe('the example pack', () => {
  it('installs from a .rsmps-plugin file and registers its node, template, action and asset', async () => {
    const { mgr, registry, host } = setup();
    const info = await mgr.install(fileOf('example-pack.rsmps-plugin', zipFolder(EXAMPLE)));
    expect(info.error).toBeUndefined();
    expect(info.status).toBe('running');
    expect(info.nodeIds).toEqual(['example-pack/tint']);
    expect(registry.get('example-pack/tint')).toBeTruthy();
    const t = host.templates()[0];
    expect(t.id).toBe('example-pack/warm-field');
    expect(validateGraph(t.graph!, registry)).toEqual([]);
    const act = host.actionsFor('example-pack/tint')[0];
    expect(act.id).toBe('example-pack/next-look');
    expect(host.info('example-pack')?.name).toBe('Example Pack');
  });
  it('is gone again after Remove: nodes, templates, actions', async () => {
    const { mgr, registry, host, store } = setup();
    await mgr.install(fileOf('example-pack.rsmps-plugin', zipFolder(EXAMPLE)));
    await mgr.remove('example-pack');
    expect(registry.get('example-pack/tint')).toBeUndefined();
    expect(host.templates()).toEqual([]);
    expect(host.actionsFor('example-pack/tint')).toEqual([]);
    expect(mgr.list()).toEqual([]);
    expect(store.map.size).toBe(0);
  });
  it('comes back at the next start-up', async () => {
    const a = setup();
    await a.mgr.install(fileOf('example-pack.rsmps-plugin', zipFolder(EXAMPLE)));
    const b = setup({ store: a.store });
    await b.mgr.restore();
    expect(b.registry.get('example-pack/tint')).toBeTruthy();
    expect(b.host.templates()).toHaveLength(1);
  });
});

describe('packs: rules of the api', () => {
  it('refuses ids outside the pack namespace and rolls back', async () => {
    const { mgr, registry } = setup();
    const main = `export default function register(api) { api.nodes.define(${NODE('tabletop/ok')}); api.nodes.define(${NODE('other/evil')}); }`;
    const info = await mgr.install(fileOf('t.rsmps-plugin', pack({}, main)));
    expect(info.status).toBe('error');
    expect(info.error).toMatch(/must start with "tabletop\/"/);
    expect(registry.get('tabletop/ok')).toBeUndefined();
  });
  it('refuses a template, action or page with a foreign id', async () => {
    for (const call of [`api.templates.add({ id: 'x/t', title: 'a', description: 'b', group: 'g', build() {} })`, `api.inspector.addAction({ id: 'x/a', nodeType: 'n', label: 'l', run() {} })`, `api.pages.add({ id: 'x/p', title: 'P', Component() {} })`]) {
      const { mgr, host } = setup();
      const info = await mgr.install(fileOf('t.rsmps-plugin', pack({}, `export default function register(api) { ${call}; }`)));
      expect(info.error, call).toMatch(/must start with "tabletop\/"/);
      expect(host.templates()).toEqual([]);
    }
  });
  it('shows the error when register() throws, and an async register works', async () => {
    const { mgr, registry } = setup();
    const bad = await mgr.install(fileOf('t.rsmps-plugin', pack({}, `export default function register(api) { api.nodes.define(${NODE('tabletop/a')}); throw new Error('boom'); }`)));
    expect(bad.error).toBe('boom');
    expect(registry.get('tabletop/a')).toBeUndefined();
    const ok = await mgr.install(fileOf('t.rsmps-plugin', pack({}, `export default async function register(api) { await Promise.resolve(); api.nodes.define([${NODE('tabletop/b')}]); api.pages.add({ id: 'tabletop/gm', title: 'GM Screen', Component() { return null; } }); }`)));
    expect(ok.status).toBe('running');
    expect(registry.get('tabletop/b')).toBeTruthy();
  });
  it('a pack can open its own page by id, and only its own', async () => {
    const { mgr, host } = setup();
    const main = `export default function register(api) { api.pages.add({ id: 'tabletop/gm', title: 'GM Screen', Component() { return null; } }); globalThis.__open = api.pages.open; }`;
    await mgr.install(fileOf('t.rsmps-plugin', pack({}, main)));
    const open = (globalThis as unknown as { __open: (id: string) => void }).__open;
    open('tabletop/gm');
    expect(host.openPageId()).toBe('tabletop/gm');
    expect(() => open('other/gm')).toThrow(/must start with/);
  });
  it('serves assets as blob addresses and keeps per-pack storage', async () => {
    const { mgr, host } = setup();
    const main = `export default function register(api) { globalThis.__asset = api.asset('a.json'); globalThis.__st = api.storage; }`;
    await mgr.install(fileOf('t.rsmps-plugin', pack({}, main, { 'a.json': '{"x":1}' })));
    expect((globalThis as unknown as { __asset: string }).__asset).toMatch(/^blob:/);
    const st = (globalThis as unknown as { __st: { get(k: string): Promise<unknown>; set(k: string, v: unknown): Promise<void>; keys(): Promise<string[]> } }).__st;
    await st.set('a', { n: 1 });
    expect(await st.get('a')).toEqual({ n: 1 });
    expect(await st.keys()).toEqual(['a']);
    expect(host.info('tabletop')).toBeTruthy();
  });
  it('single .js files (format 1) still work exactly as before', async () => {
    const { mgr, registry } = setup();
    const info = await mgr.install(fileOf('glitch.js', `export default ${NODE('example/glitch')};`));
    expect(info.status).toBe('running');
    expect(info.nodeIds).toEqual(['example/glitch']);
    expect((await mgr.install(fileOf('plain.js', `export default ${NODE('nospace')};`))).error).toMatch(/namespaced/);
    expect(registry.get('example/glitch')).toBeTruthy();
  });
});

describe('packs: licence gate', () => {
  it('does not run the pack until it has a good key', async () => {
    const { mgr, registry, host } = setup({ fetch: goodReply });
    const info = await mgr.install(fileOf('t.rsmps-plugin', pack(LICENCED, MAIN_OK)));
    expect(info.status).toBe('needs-key');
    expect(info.licence?.buyUrl).toBe('https://shop.example.com/l/tabletop');
    expect(registry.get('tabletop/token')).toBeUndefined();
    expect(host.info('tabletop')?.buyUrl).toBe('https://shop.example.com/l/tabletop');
    const ran = await mgr.enterKey('tabletop', 'KEY-1');
    expect(ran.status).toBe('running');
    expect(ran.licence?.email).toBe('m***@example.com');
    expect(registry.get('tabletop/token')).toBeTruthy();
  });
  it('a wrong key says so and keeps the pack off; the key is not stored', async () => {
    const { mgr, registry, store } = setup({ fetch: async () => ({ status: 404, json: async () => ({ success: false }) }) });
    await mgr.install(fileOf('t.rsmps-plugin', pack(LICENCED, MAIN_OK)));
    const r = await mgr.enterKey('tabletop', 'nope');
    expect(r.status).toBe('needs-key');
    expect(r.licence?.message).toMatch(/not accepted/);
    expect(registry.get('tabletop/token')).toBeUndefined();
    expect(JSON.stringify([...store.map.values()].map((v) => (v as { licence?: unknown }).licence))).not.toContain('nope');
  });
  it('the key is sent only to api.gumroad.com', async () => {
    const urls: string[] = [];
    const { mgr } = setup({ fetch: async (u) => { urls.push(u); return { status: 200, json: async () => ({ success: true }) }; } });
    await mgr.install(fileOf('t.rsmps-plugin', pack(LICENCED, MAIN_OK)));
    await mgr.enterKey('tabletop', 'KEY-1');
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(new URL(u).host).toBe('api.gumroad.com');
  });
  it('keeps working offline for 30 days after the last good check, then asks to connect once', async () => {
    let now = T0;
    const first = setup({ fetch: goodReply, now: () => now });
    await first.mgr.install(fileOf('t.rsmps-plugin', pack(LICENCED, MAIN_OK)));
    await first.mgr.enterKey('tabletop', 'KEY-1');
    now = T0 + GRACE_MS - 1000;
    const soon = setup({ store: first.store, fetch: down, now: () => now });
    await soon.mgr.restore();
    expect(soon.mgr.list()[0].status).toBe('running');
    expect(soon.registry.get('tabletop/token')).toBeTruthy();
    now = T0 + GRACE_MS + 1000;
    const late = setup({ store: first.store, fetch: down, now: () => now });
    await late.mgr.restore();
    expect(late.mgr.list()[0].status).toBe('check-needed');
    expect(late.registry.get('tabletop/token')).toBeUndefined();
    // back online: one successful check and it runs again
    const back = setup({ store: first.store, fetch: goodReply, now: () => now });
    await back.mgr.restore();
    await back.mgr.recheck('tabletop');
    expect(back.mgr.list()[0].status).toBe('running');
  });
  it('a refunded key stops the pack with a plain message', async () => {
    let now = T0;
    let reply: FetchLike = goodReply;
    const a = setup({ fetch: (u, i) => reply(u, i), now: () => now });
    await a.mgr.install(fileOf('t.rsmps-plugin', pack(LICENCED, MAIN_OK)));
    await a.mgr.enterKey('tabletop', 'KEY-1');
    reply = async () => ({ status: 200, json: async () => ({ success: true, purchase: { refunded: true } }) });
    now = T0 + 8 * 24 * 3600 * 1000;
    const info = await a.mgr.recheck('tabletop');
    expect(info?.status).toBe('revoked');
    expect(info?.error).toMatch(/refunded/);
    expect(a.registry.get('tabletop/token')).toBeUndefined();
  });
  it('an update of the pack keeps the key', async () => {
    const { mgr, registry } = setup({ fetch: goodReply });
    await mgr.install(fileOf('t.rsmps-plugin', pack(LICENCED, MAIN_OK)));
    await mgr.enterKey('tabletop', 'KEY-1');
    const info = await mgr.install(fileOf('t.rsmps-plugin', pack({ ...LICENCED, version: '1.1.0' }, MAIN_OK)));
    expect(info.status).toBe('running');
    expect(info.version).toBe('1.1.0');
    expect(registry.get('tabletop/token')).toBeTruthy();
  });
  it('Official badge only when the pack says so AND its product is on the allowlist', async () => {
    const { mgr } = setup();
    const info = await mgr.install(fileOf('t.rsmps-plugin', pack({ ...LICENCED, official: true }, MAIN_OK)));
    expect(info.official).toBe(false); // OFFICIAL_PRODUCTS is empty for now
  });
});

describe('projects remember the packs they use', () => {
  it('lists installed packs by name, drops unused ones, never holds a key', async () => {
    const { mgr, host } = setup({ fetch: goodReply });
    await mgr.install(fileOf('t.rsmps-plugin', pack(LICENCED, MAIN_OK)));
    const g = { nodes: [{ id: 'a', type: 'tabletop/token' }, { id: 'b', type: 'voronoi' }] as never, plugins: undefined };
    expect(pluginRefsFor(g, host)).toEqual([{ id: 'tabletop', name: 'Tabletop', version: '1.0.0', buyUrl: 'https://shop.example.com/l/tabletop' }]);
    expect((withPluginRefs({ nodes: [{ id: 'b', type: 'voronoi' }] as never, plugins: undefined }, host)).plugins).toBeUndefined();
  });
  it('keeps the reference of a pack that is not installed here, and cleans a stranger\'s list', () => {
    const host = new PluginHost();
    const g = { nodes: [{ id: 'a', type: 'tabletop/token' }] as never, plugins: [{ id: 'tabletop', name: 'Tabletop', buyUrl: 'https://shop.example.com/x' }] };
    expect(pluginRefsFor(g, host)).toEqual(g.plugins);
    const cleaned = parseProjectPlugins([{ id: 'ok', name: 'A', buyUrl: 'javascript:alert(1)' }, { id: 'ok2', name: 'B', buyUrl: 'https://s.example.com/p' }, { id: 'BAD ID' }, 5, { id: 'ok', name: 'dup' }]);
    expect(cleaned).toEqual([{ id: 'ok', name: 'A' }, { id: 'ok2', name: 'B', buyUrl: 'https://s.example.com/p' }]);
  });
});

describe('plugin packs in the rest of the app', () => {
  it('project files keep a clean plugins list (https buy address only)', async () => {
    const { parseGraph } = await import('./projects');
    const g = parseGraph({ schema: 'rsmps/graph', version: 2, name: 'x', project: {}, nodes: [], edges: [], plugins: [{ id: 'tabletop', name: 'Tabletop', version: '1.0.0', buyUrl: 'https://shop.example.com/l/t' }, { id: 'evil', name: 'E', buyUrl: 'http://x' }, 'junk'] });
    expect(g.plugins).toEqual([{ id: 'tabletop', name: 'Tabletop', version: '1.0.0', buyUrl: 'https://shop.example.com/l/t' }, { id: 'evil', name: 'E' }]);
    expect(parseGraph({ schema: 'rsmps/graph', version: 2, name: 'x', project: {}, nodes: [], edges: [] }).plugins).toBeUndefined();
  });
  it('templates from a pack join the template list (in their own group) and leave with it', async () => {
    const { availableTemplates, templateGroups } = await import('./templates');
    const { pluginHost } = await import('./plugin-host');
    const registry = new Registry();
    registerBuiltins(registry);
    const mgr = new PluginManagerImpl(registry, { store: memoryStore(), loadModule, host: pluginHost, appVersion: '0.90.0' });
    await mgr.install(fileOf('example-pack.rsmps-plugin', zipFolder(EXAMPLE)));
    const t = availableTemplates(registry).find((x) => x.id === 'example-pack/warm-field')!;
    expect(t.group).toBe('Color');
    expect(t.requires).toContain('example-pack/tint');
    await mgr.remove('example-pack');
    expect(availableTemplates(registry).some((x) => x.id === 'example-pack/warm-field')).toBe(false);
    expect(templateGroups(availableTemplates(registry)).length).toBeGreaterThan(0);
  });
});
