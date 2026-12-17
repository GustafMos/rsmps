/**
 * What plugin packs add to the app besides nodes: templates, inspector actions and panels, viewer overlays and full-screen pages.
 * A plain store (no React): the UI reads it and re-renders when it changes. One entry per pack, replaced or dropped as a whole,
 * so removing a pack takes everything it added with it.
 */
import type { ComponentType } from 'react';
import type { GraphDoc } from '../engine/types';

/** The editor as a pack sees it: the actions panels already use, nothing deeper. Every change is one undo step inside `batch`. */
export interface PluginEditor {
  addNodeAt(type: string, at: { x: number; y: number }, params?: Record<string, unknown>): string | null;
  connect(from: { node: string; port: string }, to: { node: string; port: string }): boolean;
  disconnect(edgeId: string): void;
  setParam(nodeId: string, key: string, value: unknown): void;
  setParams(nodeId: string, patch: Record<string, unknown>): void;
  /**
   * Set one param with NO undo step: undo and redo never take it back. For momentary values and bookkeeping that are not something the user
   * did (a page's "tap here" note on a node, a saved scene list). Everything the user would call an edit still goes through `setParam`.
   */
  setParamQuiet(nodeId: string, key: string, value: unknown): void;
  /** Bring picture, sound or video files into the Media library (the same as the Media panel's import) and say what they became. */
  importFiles(files: File[]): Promise<readonly { id: string; name: string; kind: string }[]>;
  select(ids: readonly string[]): void;
  /** Run `fn`; everything it changes is ONE undo step. */
  batch<T>(fn: () => T): T;
  undo(): void;
  toast(text: string, kind?: 'info' | 'ok' | 'error'): void;
  /** A copy of the graph level now shown: nodes (id, type, label, x, y, params) and wires. */
  read(): { nodes: readonly { id: string; type: string; label?: string; x: number; y: number; params: Record<string, unknown> }[]; edges: readonly { id: string; from: { node: string; port: string }; to: { node: string; port: string } }[]; selection: readonly string[] };
  /**
   * A read-only copy of what a live node (one with `keepsState`, such as a pack's Tokens in Live work mode) last kept, or null when it has kept
   * nothing yet. For overlays that draw live positions; poll it from a timer or `requestAnimationFrame`, it is not announced by `subscribe`.
   */
  stateOf(nodeId: string): unknown;
  /** The project's work mode ("How you'll use this project"): live nodes that keep state only run in 'live'. */
  workMode(): 'live' | 'render' | undefined;
  /** Switch the project's work mode (inside `batch`, part of the one undo step). A pack's one-step setup uses it so the thing it just built works at once. */
  setWorkMode(mode: 'live' | 'render'): void;
  /** Is the project playing (the playhead running)? Live nodes and live pictures only move while it is. */
  playing(): boolean;
  /** Play or pause the project, like the transport's button (from a tap, so the browser allows sound). Not an edit: nothing goes on the undo stack. */
  setPlaying(on: boolean): void;
  /** Called after every change of the graph or the selection. Returns the stop function. */
  subscribe(fn: () => void): () => void;
}

export type AnyComponent = ComponentType<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface PackTemplate {
  id: string;
  title: string;
  description: string;
  group: string;
  /** a ready graph, or `build(ed)`: it gets the editor of a fresh blank project tab and adds and wires nodes there */
  graph?: GraphDoc;
  build?: (ed: PluginEditor) => void | Promise<void>;
  packId: string;
}
export interface PackAction {
  id: string;
  nodeType: string;
  label: string;
  hint?: string;
  page: 'do-more';
  run: (ed: PluginEditor, nodeId: string) => void;
  packId: string;
}
export interface PackPanel { nodeType: string; Component: AnyComponent; packId: string }
export interface PackOverlay { nodeType: string; Component: AnyComponent; packId: string }
export interface PackPage { id: string; title: string; icon?: string; Component: AnyComponent; packId: string }

/** What a pack remembers about itself for the UI (the dialog, the "Pages" menu, projects that need it). */
export interface PackInfo {
  id: string;
  name: string;
  version: string;
  buyUrl?: string;
}

export interface PackContribs {
  templates: PackTemplate[];
  actions: PackAction[];
  panels: PackPanel[];
  overlays: PackOverlay[];
  pages: PackPage[];
}
export const emptyContribs = (): PackContribs => ({ templates: [], actions: [], panels: [], overlays: [], pages: [] });

/** The reference a saved project keeps about a pack it uses. Never a key. */
export interface ProjectPluginRef { id: string; name: string; version?: string; buyUrl?: string }

export class PluginHost {
  private packs = new Map<string, PackContribs>();
  private infos = new Map<string, PackInfo>();
  private listeners = new Set<() => void>();
  private rev = 0;
  /** the id of the page shown instead of the graph, or null */
  private page: string | null = null;

  version = (): number => this.rev;
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  private bump(): void {
    this.rev++;
    for (const l of [...this.listeners]) l();
  }

  set(info: PackInfo, c: PackContribs): void {
    this.packs.set(info.id, c);
    this.infos.set(info.id, info);
    this.bump();
  }
  /** A pack that is installed but not running (no licence): known by name, adds nothing. */
  setInfo(info: PackInfo): void {
    this.infos.set(info.id, info);
    this.packs.delete(info.id);
    this.bump();
  }
  remove(id: string): void {
    const had = this.packs.delete(id) || this.infos.delete(id);
    if (this.page?.startsWith(`${id}/`)) this.page = null;
    if (had) this.bump();
  }

  private all<K extends keyof PackContribs>(k: K): PackContribs[K] {
    return [...this.packs.values()].flatMap((c) => c[k] as unknown[]) as PackContribs[K];
  }
  templates = (): PackTemplate[] => this.all('templates');
  actionsFor = (nodeType: string): PackAction[] => this.all('actions').filter((a) => a.nodeType === nodeType);
  panelsFor = (nodeType: string): PackPanel[] => this.all('panels').filter((p) => p.nodeType === nodeType);
  overlaysFor = (nodeType: string): PackOverlay[] => this.all('overlays').filter((o) => o.nodeType === nodeType);
  pages = (): PackPage[] => this.all('pages');
  hasActionsFor = (nodeType: string): boolean => this.all('actions').some((a) => a.nodeType === nodeType);
  info = (id: string): PackInfo | undefined => this.infos.get(id);

  openPage(id: string | null): void {
    if (id !== null && !this.pages().some((p) => p.id === id)) return;
    if (this.page === id) return;
    this.page = id;
    this.bump();
  }
  openPageId = (): string | null => this.page;

  /** For a node type: the pack that owns it (the part before the first slash), by name if it is known. */
  packOfType(type: string): { id: string; info?: PackInfo } | null {
    const i = type.indexOf('/');
    if (i < 1) return null;
    const id = type.slice(0, i);
    return { id, info: this.infos.get(id) };
  }
}

export const pluginHost = new PluginHost();

const REF_RE = /^[a-z0-9][a-z0-9-]{0,38}$/;

/** Clean the `plugins` list of a project file (a stranger wrote it): short plain text, https addresses only. */
export function parseProjectPlugins(raw: unknown): ProjectPluginRef[] {
  if (!Array.isArray(raw)) return [];
  const out: ProjectPluginRef[] = [];
  for (const r of raw.slice(0, 50)) {
    if (!r || typeof r !== 'object') continue;
    const { id, name, version, buyUrl } = r as Record<string, unknown>;
    if (typeof id !== 'string' || !REF_RE.test(id) || out.some((o) => o.id === id)) continue;
    const ref: ProjectPluginRef = { id, name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : id };
    if (typeof version === 'string' && /^[0-9A-Za-z.+-]{1,40}$/.test(version)) ref.version = version;
    if (typeof buyUrl === 'string' && buyUrl.length <= 300) {
      try {
        const u = new URL(buyUrl);
        if (u.protocol === 'https:' && !u.username && !u.password) ref.buyUrl = u.toString();
      } catch { /* not an address: dropped */ }
    }
    out.push(ref);
  }
  return out;
}

/** Every node type used in a graph, groups opened (a stranger's file: depth and count are limited). */
export function typesUsed(nodes: unknown, into = new Set<string>(), depth = 0): Set<string> {
  if (!Array.isArray(nodes) || depth > 8) return into;
  for (const n of nodes.slice(0, 20000)) {
    if (!n || typeof n !== 'object') continue;
    const t = (n as { type?: unknown }).type;
    if (typeof t === 'string') into.add(t);
    const inner = (n as { params?: { nodes?: unknown } }).params?.nodes;
    if (Array.isArray(inner)) typesUsed(inner, into, depth + 1);
  }
  return into;
}

/**
 * The `plugins` list to save with a project: the packs whose nodes it really uses, by name, version and buy address.
 * A pack that is not installed keeps the reference the file came with. Never a licence key.
 */
export function pluginRefsFor(graph: Pick<GraphDoc, 'nodes' | 'plugins'>, host: Pick<PluginHost, 'info'> = pluginHost): ProjectPluginRef[] {
  const used = new Set<string>();
  for (const t of typesUsed(graph.nodes)) {
    const i = t.indexOf('/');
    if (i > 0) used.add(t.slice(0, i));
  }
  const out: ProjectPluginRef[] = [];
  for (const id of used) {
    const info = host.info(id);
    const old = graph.plugins?.find((p) => p.id === id);
    if (info) out.push({ id, name: info.name, version: info.version, ...(info.buyUrl ? { buyUrl: info.buyUrl } : {}) });
    else if (old) out.push(old);
  }
  return out;
}

/** The graph with its `plugins` list brought up to date (absent when no installed or remembered pack is used). */
export function withPluginRefs<T extends Pick<GraphDoc, 'nodes' | 'plugins'>>(graph: T, host?: Pick<PluginHost, 'info'>): T {
  const refs = pluginRefsFor(graph, host);
  const same = JSON.stringify(refs) === JSON.stringify(graph.plugins ?? []);
  if (same) return graph;
  const { plugins: _old, ...rest } = graph;
  return (refs.length ? { ...rest, plugins: refs } : rest) as T;
}

export type PluginHostApi = typeof pluginHost;
