/**
 * PluginManager: user-installed plugins. Two formats:
 *  1. a single ES module file (no imports) whose default export is a node definition or an array of them;
 *  2. a `.rsmps-plugin` pack (zip: plugin.json, main.js, assets/**) whose main.js default-exports `register(api)` (docs/PLUGINS.md).
 * The source (text or zip bytes) is kept in IndexedDB and re-registered on every start-up. A pack with a `licence` does not run until
 * it has a valid key (licence.ts). Plugins run with full page privileges: only install files you trust.
 */
import { APP_VERSION } from './project-upgrade/version';
import type { Registry } from '../engine/define';
import type { AnyNodeDef } from '../engine/types';
import type { PluginInfo, PluginManager, PluginStatus } from './api';
import { idbAll, idbDelete, idbGet, idbPut } from './db';
import { OFFICIAL_PRODUCTS, applyVerdict, licenceState, mayRun, verifyKey, type FetchLike, type LicenceRecord, type LicenceState } from './licence';
import { buildApi, type BuiltApi, type PackStorage, type PluginRuntime } from './plugin-api';
import { pluginHost, type PluginHostApi } from './plugin-host';
import { PACK_EXT, readPack, type ParsedPack } from './plugin-pack';
import { errorMessage, hashString } from './util';

interface StoredPlugin {
  id: string;
  fileName: string;
  text: string;
  added: number;
}
interface StoredPack {
  kind: 'pack';
  id: string;
  fileName: string;
  bytes: Uint8Array;
  added: number;
  licence?: LicenceRecord;
}
interface StoredStorage {
  kind: 'storage';
  id: string;
  data: Record<string, unknown>;
}
type Stored = StoredPlugin | StoredPack | StoredStorage;

/** Where records live. The real one is IndexedDB; tests pass a Map. */
export interface PluginStore {
  all(): Promise<Stored[]>;
  get(key: string): Promise<Stored | undefined>;
  put(key: string, value: Stored): Promise<void>;
  delete(key: string): Promise<void>;
}
const idbStore: PluginStore = {
  all: () => idbAll<Stored>('plugins'),
  get: (k) => idbGet<Stored>('plugins', k),
  put: (k, v) => idbPut('plugins', k, v),
  delete: (k) => idbDelete('plugins', k),
};

export interface ManagerOptions {
  store?: PluginStore;
  /** Import the text of an ES module. The real one uses a blob address. */
  loadModule?: (text: string) => Promise<Record<string, unknown>>;
  fetch?: FetchLike;
  now?: () => number;
  appVersion?: string;
  host?: PluginHostApi;
}

const STORAGE_MAX_BYTES = 1024 * 1024;

/** Collect node definitions from a module namespace the same way `Registry.registerModule` does. */
export function collectDefs(mod: Record<string, unknown>): AnyNodeDef[] {
  const defs: AnyNodeDef[] = [];
  const visit = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === 'object' && 'id' in v && 'inputs' in v && 'outputs' in v && 'params' in v) defs.push(v as AnyNodeDef);
  };
  Object.values(mod).forEach(visit);
  return defs;
}

async function importFromBlob(text: string): Promise<Record<string, unknown>> {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
  try {
    return (await import(/* @vite-ignore */ url)) as Record<string, unknown>;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const isZip = (b: Uint8Array) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

/** What a running pack holds, so it can be taken away. */
interface Running {
  built?: BuiltApi;
  nodeIds: string[];
}

export class PluginManagerImpl implements PluginManager {
  private infos = new Map<string, PluginInfo>();
  private running = new Map<string, Running>();
  private listeners = new Set<() => void>();
  private runtime: PluginRuntime | null = null;
  private store: PluginStore;
  private loadModule: (text: string) => Promise<Record<string, unknown>>;
  private fetchFn: FetchLike;
  private now: () => number;
  private appVersion: string;
  private host: PluginHostApi;
  private storageCache = new Map<string, Record<string, unknown>>();

  constructor(private registry: Registry, opts: ManagerOptions = {}) {
    this.store = opts.store ?? idbStore;
    this.loadModule = opts.loadModule ?? importFromBlob;
    this.fetchFn = opts.fetch ?? (((url, init) => fetch(url, init)) as FetchLike);
    this.now = opts.now ?? Date.now;
    this.appVersion = opts.appVersion ?? APP_VERSION;
    this.host = opts.host ?? pluginHost;
  }

  setRuntime(runtime: PluginRuntime): void {
    this.runtime = runtime;
  }

  list(): PluginInfo[] {
    return [...this.infos.values()];
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of [...this.listeners]) l();
  }

  /* ----------------------------------------------------------------------------- install / remove */

  async install(file: File): Promise<PluginInfo> {
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch (err) {
      return { id: `p_${hashString(file.name)}`, fileName: file.name, nodeIds: [], status: 'error', error: `Could not read the file: ${errorMessage(err)}` };
    }
    if (file.name.toLowerCase().endsWith(PACK_EXT) || isZip(bytes)) return this.installPack(file.name, bytes);
    const id = `p_${hashString(file.name)}`;
    const text = new TextDecoder().decode(bytes);
    // Re-installing the same file name replaces the old version.
    this.unload(id);
    const info = await this.loadV1(id, file.name, text);
    this.infos.set(id, info);
    try {
      const record: StoredPlugin = { id, fileName: file.name, text, added: this.now() };
      await this.store.put(id, record);
    } catch (err) {
      info.error ??= `Loaded, but could not be saved for the next session: ${errorMessage(err)}`;
    }
    this.notify();
    return info;
  }

  private async installPack(fileName: string, bytes: Uint8Array): Promise<PluginInfo> {
    let parsed: ParsedPack;
    try {
      parsed = readPack(bytes, this.appVersion);
    } catch (err) {
      return { id: `p_${hashString(fileName)}`, fileName, nodeIds: [], format: 2, status: 'error', error: errorMessage(err) };
    }
    const id = parsed.manifest.id;
    const old = (await this.store.get(id).catch(() => undefined)) as StoredPack | undefined;
    // the same pack again (an update) keeps its key, if it is for the same product
    const keep = old?.kind === 'pack' && old.licence && old.licence.key && parsed.manifest.licence ? old.licence : undefined;
    this.unload(id);
    const rec: StoredPack = { kind: 'pack', id, fileName, bytes, added: this.now(), ...(keep ? { licence: keep } : {}) };
    const info = await this.startPack(rec, parsed);
    this.infos.set(id, info);
    try {
      await this.store.put(id, rec);
    } catch (err) {
      info.error ??= `Loaded, but could not be saved for the next session: ${errorMessage(err)}`;
    }
    this.notify();
    return info;
  }

  async remove(id: string): Promise<void> {
    this.unload(id);
    this.infos.delete(id);
    this.host.remove(id);
    this.storageCache.delete(id);
    try {
      await this.store.delete(id);
      await this.store.delete(`storage:${id}`);
    } catch (err) {
      console.warn('Could not delete the stored plugin:', err);
    }
    this.notify();
  }

  /** Take back everything a plugin added (nodes, templates, panels, pages, blob addresses). */
  private unload(id: string): void {
    const r = this.running.get(id);
    if (r) {
      r.built?.dispose();
      for (const nodeId of r.nodeIds) this.registry.unregister(nodeId);
      this.running.delete(id);
    }
    this.host.remove(id);
  }

  /* ----------------------------------------------------------------------------- start-up */

  async restore(): Promise<void> {
    let stored: Stored[] = [];
    try {
      stored = await this.store.all();
    } catch (err) {
      console.warn('Could not restore plugins:', err);
      return;
    }
    const plugins = stored.filter((p): p is StoredPlugin | StoredPack => !!p && (p as StoredStorage).kind !== 'storage');
    plugins.sort((a, b) => a.added - b.added);
    const later: string[] = [];
    for (const p of plugins) {
      if ((p as StoredPack).kind === 'pack') {
        const rec = p as StoredPack;
        let parsed: ParsedPack;
        try {
          parsed = readPack(rec.bytes, this.appVersion);
        } catch (err) {
          this.infos.set(rec.id, { id: rec.id, fileName: rec.fileName, nodeIds: [], format: 2, status: 'error', error: errorMessage(err) });
          continue;
        }
        this.infos.set(rec.id, await this.startPack(rec, parsed));
        const st = parsed.manifest.licence ? licenceState(rec.licence, this.now()) : 'ok';
        if (st === 'due' || st === 'check-needed') later.push(rec.id);
      } else {
        const v1 = p as StoredPlugin;
        if (!v1.text) continue;
        this.infos.set(v1.id, await this.loadV1(v1.id, v1.fileName, v1.text));
      }
    }
    if (plugins.length) this.notify();
    // ask the shop in the background (never holds up start-up); and again whenever the device comes back online
    for (const id of later) void this.recheck(id);
    if (typeof window !== 'undefined' && !this.onlineHooked) {
      this.onlineHooked = true;
      window.addEventListener('online', () => { for (const i of this.list()) if (i.licence && i.status !== 'revoked') void this.recheck(i.id); });
    }
  }
  private onlineHooked = false;

  /* ----------------------------------------------------------------------------- format 1 */

  /** Import the module and register its nodes. Never throws: failures land in `error`. */
  private async loadV1(id: string, fileName: string, text: string): Promise<PluginInfo> {
    const before = new Set(this.registry.list().map((d) => d.id));
    try {
      const mod = await this.loadModule(text);
      const defs = collectDefs(mod);
      if (defs.length === 0) throw new Error('The file exports no node definitions. Export one (or an array of them) as the default export.');
      for (const def of defs) {
        if (typeof def.id !== 'string' || !def.id.includes('/')) {
          throw new Error(`Node id "${String(def.id)}" must be namespaced, like "myname/effect".`);
        }
        if (before.has(def.id)) throw new Error(`Node id "${def.id}" is already taken by another node or plugin.`);
      }
      const ids = this.registry.registerModule({ default: defs });
      this.running.set(id, { nodeIds: ids });
      return { id, fileName, nodeIds: ids, format: 1, status: 'running' };
    } catch (err) {
      // Roll back anything this file managed to register before failing.
      const added = this.registry.list().map((d) => d.id).filter((nodeId) => !before.has(nodeId));
      for (const nodeId of added) this.registry.unregister(nodeId);
      return { id, fileName, nodeIds: [], format: 1, status: 'error', error: errorMessage(err) };
    }
  }

  /* ----------------------------------------------------------------------------- format 2 */

  private baseInfo(rec: StoredPack, parsed: ParsedPack): PluginInfo {
    const m = parsed.manifest;
    const lic = m.licence;
    return {
      id: rec.id,
      fileName: rec.fileName,
      nodeIds: [],
      format: 2,
      name: m.name,
      version: m.version,
      author: m.author,
      description: m.description,
      official: !!m.official && !!lic && OFFICIAL_PRODUCTS.includes(lic.productId),
      ...(lic ? { licence: { buyUrl: lic.buyUrl, email: rec.licence?.email, uses: rec.licence?.uses, lastCheck: rec.licence?.lastGood || undefined, message: rec.licence?.revoked } } : {}),
    };
  }

  /** Decide whether the pack may run, and run it. Never throws. */
  private async startPack(rec: StoredPack, parsed: ParsedPack): Promise<PluginInfo> {
    const info = this.baseInfo(rec, parsed);
    const m = parsed.manifest;
    const packInfo = { id: m.id, name: m.name, version: m.version, ...(m.licence ? { buyUrl: m.licence.buyUrl } : {}) };
    if (m.licence) {
      const st: LicenceState = licenceState(rec.licence, this.now());
      if (!mayRun(st)) {
        this.host.setInfo(packInfo);
        const status: PluginStatus = st === 'needs-key' ? 'needs-key' : st === 'check-needed' ? 'check-needed' : 'revoked';
        return { ...info, status, ...(st === 'revoked' ? { error: rec.licence?.revoked } : {}) };
      }
    }
    const built = buildApi({ packId: m.id, registry: this.registry, appVersion: this.appVersion, runtime: this.runtime, assets: parsed.assets, storage: this.storageFor(m.id), openPage: (id) => this.host.openPage(id) });
    try {
      const mod = await this.loadModule(parsed.main);
      const register = mod.default;
      if (typeof register !== 'function') throw new Error('main.js must export a function as its default export: export default function register(api) { … }');
      await register(built.api);
    } catch (err) {
      built.dispose();
      this.host.setInfo(packInfo);
      return { ...info, status: 'error', error: errorMessage(err) };
    }
    this.running.set(rec.id, { built, nodeIds: built.nodeIds });
    this.host.set(packInfo, built.contribs);
    const c = built.contribs;
    return { ...info, nodeIds: [...built.nodeIds], status: 'running', adds: { templates: c.templates.length, pages: c.pages.length, actions: c.actions.length } };
  }

  private storageFor(packId: string): PackStorage {
    const load = async (): Promise<Record<string, unknown>> => {
      let data = this.storageCache.get(packId);
      if (!data) {
        const rec = (await this.store.get(`storage:${packId}`).catch(() => undefined)) as StoredStorage | undefined;
        data = rec?.kind === 'storage' && rec.data && typeof rec.data === 'object' ? { ...rec.data } : {};
        this.storageCache.set(packId, data);
      }
      return data;
    };
    const save = async (data: Record<string, unknown>) => {
      if (JSON.stringify(data).length > STORAGE_MAX_BYTES) throw new Error('The plugin storage is full (1 MB per plugin).');
      await this.store.put(`storage:${packId}`, { kind: 'storage', id: `storage:${packId}`, data });
    };
    return {
      get: async (k) => (await load())[k],
      set: async (k, v) => {
        const data = await load();
        const next = { ...data, [k]: v };
        await save(next); // throws before the cache changes when it is too big
        this.storageCache.set(packId, next);
      },
      remove: async (k) => {
        const data = { ...(await load()) };
        delete data[k];
        this.storageCache.set(packId, data);
        await save(data);
      },
      keys: async () => Object.keys(await load()),
    };
  }

  /* ----------------------------------------------------------------------------- licence */

  private async packRecord(id: string): Promise<{ rec: StoredPack; parsed: ParsedPack } | null> {
    const rec = (await this.store.get(id).catch(() => undefined)) as StoredPack | undefined;
    if (!rec || rec.kind !== 'pack') return null;
    try {
      return { rec, parsed: readPack(rec.bytes, this.appVersion) };
    } catch {
      return null;
    }
  }

  async enterKey(id: string, key: string): Promise<PluginInfo> {
    const cur = this.infos.get(id);
    const got = await this.packRecord(id);
    if (!got || !got.parsed.manifest.licence) return cur ?? { id, fileName: id, nodeIds: [], status: 'error', error: 'This plugin does not need a key.' };
    const lic = got.parsed.manifest.licence;
    const trimmed = key.trim();
    if (!trimmed) return this.withMessage(cur!, 'Type or paste the licence key first.');
    const v = await verifyKey(this.fetchFn, lic.productId, trimmed, true);
    if (!v.ok) {
      if (v.reason === 'revoked') {
        this.unload(id);
        const rec: StoredPack = { ...got.rec, licence: applyVerdict({ key: trimmed, lastGood: 0 }, v, this.now()) };
        await this.store.put(id, rec).catch(() => undefined);
        return this.refreshInfo(rec, got.parsed);
      }
      return this.withMessage(cur ?? this.baseInfo(got.rec, got.parsed), v.message);
    }
    const rec: StoredPack = { ...got.rec, licence: applyVerdict({ key: trimmed, lastGood: 0 }, v, this.now()) };
    await this.store.put(id, rec).catch(() => undefined);
    this.unload(id);
    return this.refreshInfo(rec, got.parsed);
  }

  async recheck(id: string): Promise<PluginInfo | undefined> {
    const got = await this.packRecord(id);
    const lic = got?.parsed.manifest.licence;
    if (!got || !lic || !got.rec.licence?.key) return this.infos.get(id);
    const v = await verifyKey(this.fetchFn, lic.productId, got.rec.licence.key, false);
    if (v.ok === false && v.reason === 'network') return this.infos.get(id); // offline: the grace time keeps counting
    const rec: StoredPack = { ...got.rec, licence: applyVerdict(got.rec.licence, v, this.now()) };
    await this.store.put(id, rec).catch(() => undefined);
    const wasRunning = this.running.has(id);
    const shouldRun = mayRun(licenceState(rec.licence, this.now()));
    if (wasRunning && shouldRun) {
      const info = { ...this.infos.get(id)!, ...this.baseInfo(rec, got.parsed), nodeIds: this.infos.get(id)!.nodeIds, status: 'running' as const, adds: this.infos.get(id)!.adds };
      this.infos.set(id, info);
      this.notify();
      return info;
    }
    this.unload(id);
    return this.refreshInfo(rec, got.parsed);
  }

  private async refreshInfo(rec: StoredPack, parsed: ParsedPack): Promise<PluginInfo> {
    const info = await this.startPack(rec, parsed);
    this.infos.set(rec.id, info);
    this.notify();
    return info;
  }

  private withMessage(info: PluginInfo, message: string): PluginInfo {
    const next = { ...info, licence: info.licence ? { ...info.licence, message } : info.licence };
    this.infos.set(info.id, next);
    this.notify();
    return next;
  }
}
