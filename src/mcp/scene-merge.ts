/**
 * make_scene keeps big scenes small: the recipe shapes of one group that share a Material become ONE 3D Modeler (its recipe holds each
 * shape, sized, turned and moved into place), and equal shapes share one node. Each look stays its own wired Material.
 * A tipped shape whose pattern turns with it stays a node of its own; a wood that follows each piece may be joined.
 * Works on the finished node list, after sizes and overlaps were measured; a shape anything else points at is left as it is.
 */
import { buildRecipe } from '../engine/lib/recipe';
import { MAX_LINES, MAX_TEXT, parse, tokenize } from '../engine/lib/recipe/parse';
import { hyphenWords } from '../engine/lib/recipe/run';
import { findPreset } from '../engine/presets';
import type { SpecNode } from './tools';

/** A group with fewer plain shapes than this is left as written. */
const MANY = 4;
const PLACE_KEYS = ['moveX', 'moveY', 'moveZ', 'rotX', 'rotY', 'rotZ', 'objectScale'];
const SHAPE_KEYS = ['startShape', 'recipe', 'shading', 'objectScale', 'rotX', 'rotY', 'rotZ'];

interface Wire {
  from: string;
  fromPort: string;
  to: string;
  toPort: string;
}
const read = (w: string): Wire => {
  const [a, b] = w.split('->').map((s) => s.trim().split('.'));
  return { from: a[0], fromPort: a[1], to: b[0], toPort: b[1] };
};
const write = (w: Wire): string => `${w.from}.${w.fromPort} -> ${w.to}.${w.toPort}`;

/** One shape and how it is placed. */
export interface Placed {
  recipe: string;
  place: Record<string, unknown>;
}

const num = (v: unknown, fallback = 0): number => (typeof v === 'number' ? v : fallback);

/** The statements of one shape, its names made its own (`name_k`), ending in `out_k` = the shape where it stands. */
function own(shape: Placed, k: number): string[] {
  const statements = parse(shape.recipe, hyphenWords());
  const names = new Set(statements.flatMap((s) => (s.name ? [s.name] : [])));
  const lines = shape.recipe.split('\n');
  const tokens = tokenize(shape.recipe, hyphenWords());
  const edits: { line: number; column: number; length: number; text: string }[] = [];
  tokens.forEach((t, i) => {
    // `name=` inside a line is a named number (round=2), not one of the recipe's names
    const named = tokens[i + 1]?.text === '=' && !(i === 0 || tokens[i - 1].t === 'nl');
    if (t.t === 'word' && names.has(t.text) && !named) edits.push({ line: t.line, column: t.column, length: t.text.length, text: `${t.text}_${k}` });
  });
  const last = statements[statements.length - 1];
  const result = last.name ? `${last.name}_${k}` : `shape_${k}`;
  if (!last.name) edits.push({ line: last.line, column: last.column, length: 0, text: `shape_${k} = ` });
  for (const e of edits.sort((a, b) => b.line - a.line || b.column - a.column)) {
    const l = lines[e.line - 1];
    lines[e.line - 1] = l.slice(0, e.column - 1) + e.text + l.slice(e.column - 1 + e.length);
  }
  const p = shape.place;
  const size = num(p.objectScale, 1);
  const turn = [num(p.rotX), num(p.rotY), num(p.rotZ)];
  const move = [num(p.moveX), num(p.moveY), num(p.moveZ)];
  const steps = [...(size === 1 ? [] : [`scale ${size}`]), ...(turn.some((v) => v) ? [`rot ${turn.join(' ')}`] : []), ...(move.some((v) => v) ? [`at ${move.join(' ')}`] : [])];
  return [...lines.filter((l) => l.trim() && !l.trim().startsWith('#')), `out_${k} = ${[result, ...steps].join(' | ')}`];
}

/** One recipe holding all these shapes where they stand. */
export function joinRecipes(shapes: readonly Placed[]): string {
  const lines = shapes.flatMap((s, k) => own(s, k));
  lines.push(`out_0${shapes.slice(1).map((_, i) => ` | add (out_${i + 1})`).join('')}`);
  return lines.join('\n');
}

/** Shapes in bunches that each fit one recipe. */
function bunches<T>(list: T[], shapeOf: (t: T) => Placed): T[][] {
  const out: T[][] = [];
  let at: T[] = [];
  let lines = 0;
  let chars = 0;
  for (const item of list) {
    const text = own(shapeOf(item), at.length).join('\n');
    const n = text.split('\n').length;
    if (at.length && (lines + n > MAX_LINES - 2 || chars + text.length > MAX_TEXT - 1500 || at.length >= 64)) {
      out.push(at);
      at = [];
      lines = chars = 0;
    }
    at.push(item);
    lines += n;
    chars += text.length;
  }
  if (at.length) out.push(at);
  return out;
}

/** Nodes whose picture has a direction. */
const DIRECTED = ['texture-wave', 'texture-tiles', 'texture-weave', 'texture-scratches'];

/** Does this Material's pattern lie along the axes of the model, so that it turns with the model? (Not when it follows each piece.) */
function turnsWithModel(n: SpecNode | undefined, wired: boolean): boolean {
  if (!n) return false;
  if (!n.type.startsWith('preset:')) return wired && n.params?.grain !== 'piece';
  const d = findPreset('material', n.type.slice(7));
  if (!d) return true;
  const label = d.show.find((s) => s.param === 'grain')?.label;
  const grain = (label !== undefined ? n.params?.[label] : undefined) ?? d.nodes.find((x) => x.type === 'material' && x.params?.grain !== undefined)?.params?.grain;
  return grain !== 'piece' && d.nodes.some((x) => DIRECTED.includes(x.type) || x.params?.stretchX !== undefined || x.params?.anisotropy !== undefined);
}

/** Turned so that a pattern would come out another way if it were laid on the group instead. */
const tipped = (p: Record<string, unknown>): boolean => num(p.rotX) % 180 !== 0 || num(p.rotZ) % 180 !== 0 || num(p.rotY) % 90 !== 0;

export async function mergeShapes(nodes: SpecNode[], wires: string[], keep: ReadonlySet<string>): Promise<{ nodes: SpecNode[]; wires: string[]; merged: number }> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let list = wires.map(read);
  const into = (id: string) => list.filter((w) => w.to === id);
  const outOf = (id: string) => list.filter((w) => w.from === id);
  const only = (params: Record<string, unknown> | undefined, keys: string[]) => Object.keys(params ?? {}).every((k) => keys.includes(k));
  const gone = new Set<string>();
  const added: SpecNode[] = [];
  let merged = 0;
  const plain = (id: string): boolean => {
    const n = byId.get(id);
    return !!n && !keep.has(id) && !gone.has(id) && n.type === 'modeler-3d' && n.params?.startShape === 'recipe' && only(n.params, SHAPE_KEYS) && num(n.params.objectScale, 1) === 1 && !num(n.params.rotX) && !num(n.params.rotY) && !num(n.params.rotZ) && into(id).every((w) => w.toPort === 'material') && outOf(id).length === 1;
  };

  for (const g of nodes) {
    if (g.type !== 'group-3d' || g.id === 'world') continue;
    interface Child {
      shape: string;
      group: string | null;
      material: string;
      look: Placed;
      shading: unknown;
    }
    const children: Child[] = [];
    for (const w of into(g.id)) {
      if (w.toPort !== 'models') continue;
      let shape = w.from;
      let group: string | null = null;
      let place: Record<string, unknown> = {};
      const p = byId.get(shape);
      // a shape placed by a group of its own: the place goes into the recipe
      if (p?.type === 'group-3d' && !keep.has(p.id) && only(p.params, PLACE_KEYS) && outOf(p.id).length === 1 && into(p.id).length === 1 && into(p.id)[0].toPort === 'models') {
        group = p.id;
        place = p.params ?? {};
        shape = into(p.id)[0].from;
      }
      if (!plain(shape)) continue;
      const n = byId.get(shape)!;
      const material = into(shape)[0];
      if (material && tipped(place) && turnsWithModel(byId.get(material.from), into(material.from).length > 0)) continue;
      children.push({ shape, group, material: material ? `${material.from}.${material.fromPort}` : '', look: { recipe: String(n.params!.recipe), place }, shading: n.params!.shading });
    }
    if (children.length < MANY) continue;
    const kinds = new Map<string, Child[]>();
    for (const c of children) {
      const key = `${c.material}|${String(c.shading)}`;
      kinds.set(key, [...(kinds.get(key) ?? []), c]);
    }
    for (const same of kinds.values()) {
      if (same.length < 2) continue;
      for (const bunch of bunches(same, (c) => c.look)) {
        if (bunch.length < 2) continue;
        const recipe = joinRecipes(bunch.map((c) => c.look));
        try {
          await buildRecipe(recipe);
        } catch {
          continue; // too many faces together, or a recipe that does not join: they stay apart
        }
        const material = bunch[0].material;
        let id = `${g.id}_${material ? material.split('.')[0] : 'shapes'}`.slice(0, 38);
        for (let i = 2; byId.has(id); i++) id = `${g.id.slice(0, 34)}_${i}`;
        const node: SpecNode = { id, type: 'modeler-3d', params: { ...byId.get(bunch[0].shape)!.params, recipe } };
        byId.set(id, node);
        added.push(node);
        const out = new Set(bunch.flatMap((c) => (c.group ? [c.shape, c.group] : [c.shape])));
        for (const x of out) gone.add(x);
        list = list.filter((w) => !out.has(w.from) && !out.has(w.to));
        if (material) list.push({ from: material.split('.')[0], fromPort: material.split('.')[1], to: id, toPort: 'material' });
        list.push({ from: id, fromPort: 'model', to: g.id, toPort: 'models' });
        merged += bunch.length;
      }
    }
  }

  // equal shapes with the same Material are one node
  const first = new Map<string, string>();
  for (const n of [...nodes, ...added]) {
    if (n.type !== 'modeler-3d' || keep.has(n.id) || gone.has(n.id)) continue;
    const inputs = into(n.id);
    if (inputs.some((w) => w.toPort !== 'material')) continue;
    const key = JSON.stringify([n.params, inputs.map((w) => `${w.from}.${w.fromPort}`)]);
    const have = first.get(key);
    // a node can give one consumer one wire only
    const taken = new Set(have ? outOf(have).map((w) => `${w.to}.${w.toPort}`) : []);
    if (have === undefined) first.set(key, n.id);
    else if (!outOf(n.id).some((w) => taken.has(`${w.to}.${w.toPort}`))) {
      list = list.filter((w) => w.to !== n.id).map((w) => (w.from === n.id ? { ...w, from: have } : w));
      gone.add(n.id);
      merged++;
    }
  }

  return { nodes: [...nodes, ...added].filter((n) => !gone.has(n.id)), wires: list.map(write), merged };
}
