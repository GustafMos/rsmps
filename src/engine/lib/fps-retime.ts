/**
 * Changing the project FPS keeps the look: settings that count PROJECT frames ("Every N frames", "Zoom per frame", `perFrame` in types.ts)
 * are rewritten for the new rate, so the effect runs at the same speed in seconds. Pure; no render reads any of this. The editor calls it
 * in the same undo step as the FPS change (`ed.setProject`, and a clip import that sets the rate). See docs/ENGINE.md.
 */
import type { Edge, GraphDoc, NodeInstance, NumberParam, ParamDef } from '../types';
import type { Registry } from '../define';
import { defOf, GROUP_TYPE, groupData, PATH_SEP } from '../group';
import { processResultOf } from '../process';

/** What was last written into one setting, and what it came from. Never saved. */
export interface RetimeEntry {
  base: number;
  baseFps: number;
  baseStride: number;
  wrote: number;
  wroteFps: number;
  wroteStride: number;
}
/** Kept by the editor for the open project: typing 24 -> 2 -> 25 computes from the 24 values, so rounding and clamping destroy nothing. */
export type RetimeMemo = Map<string, RetimeEntry>;

export interface Retimed {
  doc: GraphDoc;
  /** Settings the user can see that got another value. */
  changed: number;
  /** Nodes with a stored bake / process result that would have changed: left as they were, so the result stays good. */
  leftAlone: number;
}

const tidy = (v: number): number => Math.round(v * 1e9) / 1e9;

/** The value `v` of a setting for `r` = new fps / old fps. */
export function retimeValue(def: NumberParam, v: number, r: number): number {
  if (r === 1 || !def.perFrame || !Number.isFinite(v)) return v;
  let out = v;
  switch (def.perFrame) {
    case 'count': {
      if (v === 0 || (v === -1 && def.min === -1) || def.perFrameKeep?.includes(v)) return v;
      out = v * r;
      // a count that was not 0 never rounds to 0 ("off")
      if (def.integer) out = Math.sign(out) * Math.max(1, Math.round(Math.abs(out)));
      break;
    }
    case 'add':
      out = v / r;
      break;
    case 'multiply':
      out = v > 0 ? v ** (1 / r) : v;
      break;
    case 'lose':
      out = 1 - Math.max(0, 1 - v) ** (1 / r);
      break;
    case 'spread':
      out = v / Math.sqrt(r);
      break;
  }
  if (def.integer) out = Math.round(out);
  else out = tidy(out);
  return Math.min(def.max ?? Infinity, Math.max(def.min ?? -Infinity, out));
}

type Params = Record<string, unknown>;

const numberDef = (d: ParamDef | undefined): NumberParam | null => (d?.type === 'number' && d.perFrame ? d : null);

const numberOf = (def: NumberParam, params: Params, key: string): number => Number(params[key] ?? def.absent ?? def.default);

/** A node's parameters as the kernel would see them: defaults, stored values, then what a group around it sets. */
function effective(params: Record<string, ParamDef>, stored: Params, over?: Params): Params {
  const out: Params = {};
  for (const [k, d] of Object.entries(params)) out[k] = d.absent ?? d.default;
  return { ...out, ...stored, ...over };
}

/** The setting an exposed group value ends in (through nested groups): the group's own definition is only a snapshot. */
function leafOf(registry: Registry, nodes: readonly NodeInstance[], nodeId: string, param: string, over?: Params): { node: NodeInstance; params: Params; defs: Record<string, ParamDef>; key: string } | null {
  const node = nodes.find((n) => n.id === nodeId);
  if (!node) return null;
  if (node.type === GROUP_TYPE) {
    const data = groupData(node);
    const x = data.exposed.find((e) => e.id === param);
    if (!x) return null;
    const value = over?.[x.id] ?? node.params[x.id];
    return leafOf(registry, data.nodes, x.node, x.param, value === undefined ? undefined : { [x.param]: value });
  }
  const def = defOf(registry, node);
  return def ? { node, params: effective(def.params, node.params, over), defs: def.params, key: param } : null;
}

export function retimeForFps(doc: GraphDoc, registry: Registry, fromFps: number, toFps: number, memo: RetimeMemo = new Map()): Retimed {
  const same: Retimed = { doc, changed: 0, leftAlone: 0 };
  if (!(fromFps > 0) || !(toFps > 0) || fromFps === toFps) return same;
  let changed = 0;
  let leftAlone = 0;

  /** The new value of one setting. `stride` / `newStride`: the spacing a sample count is measured in, before and after. */
  const next = (key: string, def: NumberParam, current: number, stride = 1, newStride = 1): number => {
    const m = memo.get(key);
    const ours = !!m && m.wrote === current && m.wroteFps === fromFps && m.wroteStride === stride;
    const base = ours ? m.base : current;
    const baseFps = ours ? m.baseFps : fromFps;
    const baseStride = ours ? m.baseStride : stride;
    let r = toFps / baseFps;
    if (def.perFrameStride) r *= baseStride / newStride;
    const out = retimeValue(def, base, r);
    memo.set(key, { base, baseFps, baseStride, wrote: out, wroteFps: toFps, wroteStride: newStride });
    return out;
  };

  /** `over`: values a group sets on its inner nodes. `shown`: inner settings that a group shows as its own (counted there). */
  const level = (nodes: readonly NodeInstance[], edges: readonly Edge[], prefix: string, over: Map<string, Params>, shown: Map<string, Set<string>>): NodeInstance[] => {
    const wired = new Set(edges.map((e) => `${e.to.node}\n${e.to.port}`));
    let any = false;
    const out = nodes.map((node) => {
      const def = defOf(registry, node);
      if (!def) return node;
      const path = prefix + node.id;
      const before = changed;
      const patch: Params = {};
      const counts = (key: string) => !wired.has(`${node.id}\n${key}`) && !shown.get(node.id)?.has(key);

      if (node.type === GROUP_TYPE) {
        const data = groupData(node);
        const innerOver = new Map<string, Params>();
        const innerShown = new Map<string, Set<string>>();
        for (const x of data.exposed) {
          const value = over.get(node.id)?.[x.id] ?? node.params[x.id];
          if (value === undefined) continue;
          innerOver.set(x.node, { ...innerOver.get(x.node), [x.param]: value });
          innerShown.set(x.node, (innerShown.get(x.node) ?? new Set()).add(x.param));
          const leaf = leafOf(registry, data.nodes, x.node, x.param, { [x.param]: value });
          const p = leaf && numberDef(leaf.defs[leaf.key]);
          if (!leaf || !p || !(x.id in node.params) || (p.perFrameWhen && !p.perFrameWhen(leaf.params))) continue;
          const current = Number(node.params[x.id]);
          const stride = strideOf(leaf.defs, leaf.params, p);
          const newStride = p.perFrameStride ? retimeValue(leaf.defs[p.perFrameStride] as NumberParam, stride, toFps / fromFps) : 1;
          const value2 = next(`${path}:${x.id}`, p, current, stride, newStride);
          if (value2 === current) continue;
          patch[x.id] = value2;
          if (counts(x.id) && (!p.visibleIf || p.visibleIf(leaf.params as never))) changed++;
        }
        const inner = level(data.nodes, data.edges, path + PATH_SEP, innerOver, innerShown);
        if (inner !== data.nodes) patch.nodes = inner;
      } else {
        const params = effective(def.params, node.params, over.get(node.id));
        // sample counts last: they need the new spacing
        const keys = Object.keys(def.params).filter((k) => numberDef(def.params[k])).sort((a, b) => Number(!!numberDef(def.params[a])!.perFrameStride) - Number(!!numberDef(def.params[b])!.perFrameStride));
        for (const key of keys) {
          const p = def.params[key] as NumberParam;
          if (p.perFrameWhen && !p.perFrameWhen(params)) continue;
          const current = numberOf(p, node.params, key);
          const stride = strideOf(def.params, effective(def.params, node.params), p);
          const newStride = p.perFrameStride ? Number(patch[p.perFrameStride] ?? stride) : 1;
          const value = next(`${path}:${key}`, p, current, stride, newStride);
          if (value === current) continue;
          patch[key] = value;
          if (counts(key) && (!p.visibleIf || p.visibleIf(params as never))) changed++;
        }
      }

      if (!Object.keys(patch).length) return node;
      // A stored result was made from the old values: keep them, or the result would be thrown away.
      if (def.process && processResultOf(node, def)) {
        changed = before;
        leftAlone++;
        return node;
      }
      any = true;
      return { ...node, params: { ...node.params, ...patch } };
    });
    return any ? out : (nodes as NodeInstance[]);
  };

  const nodes = level(doc.nodes, doc.edges, '', new Map(), new Map());
  return { doc: nodes === doc.nodes ? doc : { ...doc, nodes }, changed, leftAlone };
}

function strideOf(defs: Record<string, ParamDef>, params: Params, p: NumberParam): number {
  const d = p.perFrameStride ? (defs[p.perFrameStride] as NumberParam | undefined) : undefined;
  return d ? numberOf(d, params, p.perFrameStride!) : 1;
}

/** The one message of a change of FPS, or null when nothing needs saying. */
export function retimeMessage(r: Pick<Retimed, 'changed' | 'leftAlone'>): string | null {
  const said: string[] = [];
  if (r.changed) said.push(`Adjusted ${r.changed} ${r.changed === 1 ? 'setting' : 'settings'} so everything keeps its speed.`);
  if (r.leftAlone) said.push(`${r.leftAlone} baked ${r.leftAlone === 1 ? 'node was' : 'nodes were'} left alone.`);
  return said.length ? said.join(' ') : null;
}
