/**
 * The `api` object handed to a pack's `register(api)` (see docs/PLUGINS.md). One is made per pack; everything the pack adds through it
 * is remembered, so it can all be taken away again when the pack is removed, replaced or switched off.
 */
import type { Registry } from '../engine/define';
import type { AnyNodeDef } from '../engine/types';
import { emptyContribs, type AnyComponent, type PackContribs, type PluginEditor } from './plugin-host';
import { mimeOf } from './plugin-pack';

/** What the UI hands to packs. Set once at start-up (src/ui/plugins/runtime.ts). */
export interface PluginRuntime {
  react: unknown;
  /** the app's own small components: Button, Toggle, Slider, Select, Section, Hint, and the hook useGraph */
  ui: Record<string, unknown>;
  editor: () => PluginEditor;
  isPhone: () => boolean;
}

export interface PackStorage {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export interface TemplateSpec {
  id: string;
  title: string;
  description: string;
  group: string;
  graph?: import('../engine/types').GraphDoc;
  build?: (ed: PluginEditor) => void | Promise<void>;
}
export interface ActionSpec { id: string; nodeType: string; label: string; hint?: string; page?: 'do-more'; run: (ed: PluginEditor, nodeId: string) => void }
export interface PanelSpec { id?: string; nodeType: string; Component: AnyComponent }
export interface OverlaySpec { id?: string; nodeType: string; Component: AnyComponent }
export interface PageSpec { id: string; title: string; icon?: string; Component: AnyComponent }

export interface PluginApi {
  app: { version: string; isPhone(): boolean };
  react: unknown;
  ui: Record<string, unknown>;
  nodes: { define(def: AnyNodeDef | AnyNodeDef[]): void };
  templates: { add(t: TemplateSpec): void };
  inspector: { addAction(a: ActionSpec): void; addPanel(p: PanelSpec): void };
  viewer: { addOverlay(o: OverlaySpec): void };
  /** `open(id)` shows one of this pack's own pages now (from a button or an action), as File > Pages does. */
  pages: { add(p: PageSpec): void; open(id: string): void };
  asset(path: string): string;
  storage: PackStorage;
  editor(): PluginEditor;
}

export interface BuiltApi {
  api: PluginApi;
  /** ids of the nodes it registered */
  nodeIds: string[];
  contribs: PackContribs;
  /** Take back everything: nodes, blob addresses. The contributions are dropped by the caller (host.remove). */
  dispose(): void;
}

export interface ApiDeps {
  packId: string;
  registry: Registry;
  appVersion: string;
  runtime: PluginRuntime | null;
  assets: Map<string, Uint8Array>;
  storage: PackStorage;
  /** Show a page (the host's `openPage`). */
  openPage?: (id: string) => void;
}

function mustBeOwn(packId: string, id: unknown, what: string): string {
  if (typeof id !== 'string' || !id.startsWith(`${packId}/`) || id.length <= packId.length + 1 || !/^[a-z0-9][a-z0-9/_.-]*$/.test(id)) {
    throw new Error(`${what} id "${String(id)}" must start with "${packId}/" (lowercase, digits and dashes).`);
  }
  return id;
}

export function buildApi(d: ApiDeps): BuiltApi {
  const contribs = emptyContribs();
  const nodeIds: string[] = [];
  const urls = new Map<string, string>();
  let disposed = false;
  const live = () => {
    if (disposed) throw new Error('This plugin was switched off or removed; it can no longer add anything.');
  };
  const needRuntime = (): PluginRuntime => {
    if (!d.runtime) throw new Error('The app is not ready for plugin screens yet.');
    return d.runtime;
  };
  const component = (c: unknown, what: string): AnyComponent => {
    if (typeof c !== 'function' && !(c && typeof c === 'object')) throw new Error(`${what}: "Component" must be a React component.`);
    return c as AnyComponent;
  };
  const text = (v: unknown, what: string, max = 120): string => {
    if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Error(`${what} must be text of 1 to ${max} characters.`);
    return v;
  };
  const api: PluginApi = {
    app: { version: d.appVersion, isPhone: () => !!d.runtime?.isPhone() },
    get react() { return needRuntime().react; },
    get ui() { return needRuntime().ui; },
    nodes: {
      define(def) {
        live();
        for (const one of Array.isArray(def) ? def : [def]) {
          mustBeOwn(d.packId, one?.id, 'Node');
          if (d.registry.get(one.id)) throw new Error(`Node id "${one.id}" is already taken by another node or plugin.`);
          d.registry.register(one);
          nodeIds.push(one.id);
        }
      },
    },
    templates: {
      add(t) {
        live();
        mustBeOwn(d.packId, t?.id, 'Template');
        if (!t.graph && typeof t.build !== 'function') throw new Error(`Template "${t.id}" needs a "graph" or a "build(ed)" function.`);
        if (t.graph && (t.graph.schema !== 'rsmps/graph' || !Array.isArray(t.graph.nodes) || !Array.isArray(t.graph.edges))) throw new Error(`Template "${t.id}": "graph" is not a project graph.`);
        contribs.templates.push({ id: t.id, title: text(t.title, 'Template title', 80), description: text(t.description ?? '', 'Template description', 300), group: text(t.group, 'Template group', 40), graph: t.graph, build: t.build, packId: d.packId });
      },
    },
    inspector: {
      addAction(a) {
        live();
        mustBeOwn(d.packId, a?.id, 'Action');
        if (typeof a.run !== 'function') throw new Error(`Action "${a.id}" needs a run(ed, nodeId) function.`);
        contribs.actions.push({ id: a.id, nodeType: text(a.nodeType, 'Action nodeType', 80), label: text(a.label, 'Action label', 60), hint: a.hint ? text(a.hint, 'Action hint', 300) : undefined, page: 'do-more', run: a.run, packId: d.packId });
      },
      addPanel(p) {
        live();
        if (p.id !== undefined) mustBeOwn(d.packId, p.id, 'Panel');
        contribs.panels.push({ nodeType: text(p?.nodeType, 'Panel nodeType', 80), Component: component(p.Component, 'Panel'), packId: d.packId });
      },
    },
    viewer: {
      addOverlay(o) {
        live();
        if (o.id !== undefined) mustBeOwn(d.packId, o.id, 'Overlay');
        contribs.overlays.push({ nodeType: text(o?.nodeType, 'Overlay nodeType', 80), Component: component(o.Component, 'Overlay'), packId: d.packId });
      },
    },
    pages: {
      add(p) {
        live();
        mustBeOwn(d.packId, p?.id, 'Page');
        contribs.pages.push({ id: p.id, title: text(p.title, 'Page title', 40), icon: p.icon, Component: component(p.Component, 'Page'), packId: d.packId });
      },
      open(id) {
        live();
        mustBeOwn(d.packId, id, 'Page');
        d.openPage?.(id);
      },
    },
    asset(path) {
      live();
      const hit = urls.get(path);
      if (hit) return hit;
      const bytes = d.assets.get(path);
      if (!bytes) throw new Error(`The plugin has no asset "${path}" (files go in the assets folder).`);
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeOf(path) }));
      urls.set(path, url);
      return url;
    },
    storage: d.storage,
    editor: () => needRuntime().editor(),
  };
  return {
    api,
    nodeIds,
    contribs,
    dispose() {
      disposed = true;
      for (const id of nodeIds) d.registry.unregister(id);
      nodeIds.length = 0;
      for (const u of urls.values()) URL.revokeObjectURL(u);
      urls.clear();
    },
  };
}
