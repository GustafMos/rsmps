/**
 * `copies.vary.colors` with looks ({"windows": ["glowing warm", "dark glass"]}): a Model Array colors its copies but cannot change a
 * Material, so the thing is made once per choice (hidden parts beside it, each naming its own look) and the array picks among those
 * shapes. A look listed twice is two shapes, so it is picked twice as often. PURE: a rewritten copy of the parts.
 */
import { lookParams } from './looks';
import type { PartDef, VaryDef } from './scene-request';

/** Shapes one set of copies can pick among. */
export const MAX_VARIANTS = 16;

const isHex = (x: unknown): boolean => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x);
/** A choice list is one of looks when any entry is not a plain colour. */
export const isLookList = (list: unknown): boolean => Array.isArray(list) && list.some((x) => !isHex(x));
export const lookProblem = (x: unknown): string | null => {
  if (isHex(x)) return null;
  const got = lookParams(x as never);
  return 'error' in got ? got.error : null;
};

type Parts = Record<string, PartDef>;

/** Keys that say where and how often; the rest of a part says what it is. */
const PLACING = ['at', 'ivy', 'turn', 'size', 'copies', 'on', 'path', 'springs', 'roll', 'rollAxis', 'spin', 'floats', 'center', 'hide'] as const;

/** `def` with the looks of the parts named in `looks` replaced, looked for in its groups and in what it uses. */
function dressed(name: string, def: PartDef, looks: Record<string, unknown>, siblings: Parts, top: Parts, found: Set<string>, seen: Set<PartDef>): { def: PartDef; changed: boolean } {
  const mine = name in looks ? name : '*' in looks ? '*' : null;
  if (mine) {
    found.add(mine);
    const choice = looks[mine];
    const look = isHex(choice) ? { ...(def.look && typeof def.look === 'object' ? def.look : def.look ? { base: def.look } : {}), color: choice } : choice;
    // a group has no look of its own: each of its shapes takes it
    if (!def.parts) return { def: { ...def, look: look as PartDef['look'] }, changed: true };
    looks = { ...looks, '*': choice };
  }
  if (seen.has(def)) return { def, changed: false };
  seen.add(def);
  let out = def;
  let changed = false;
  if (def.parts) {
    const inner: Parts = {};
    for (const [n, p] of Object.entries(def.parts)) {
      const d = dressed(n, p, looks, def.parts, top, found, seen);
      inner[n] = d.def;
      changed ||= d.changed;
    }
    if (changed) out = { ...def, parts: inner };
  } else if (def.use !== undefined && def.look === undefined) {
    // what it uses, dressed, takes its place inside it
    const used: Parts = {};
    for (const n of [def.use].flat()) {
      const source = n in siblings && siblings[n] !== def ? siblings[n] : top[n];
      if (!source) continue;
      const d = dressed(n, bare(source), looks, siblings, top, found, seen);
      used[n] = d.def;
      changed ||= d.changed;
    }
    if (changed) {
      const { use: _, ...rest } = def;
      out = { ...rest, parts: used };
    }
  }
  seen.delete(def);
  return { def: out, changed };
}

/** A part as it is used by name: without where it stands. */
function bare(def: PartDef): PartDef {
  const out = { ...def };
  for (const k of PLACING) delete out[k];
  return out;
}

/** Every combination of the lists, in order. */
const combos = (lists: [string, unknown[]][]): Record<string, unknown>[] => lists.reduce<Record<string, unknown>[]>((all, [name, list]) => all.flatMap((c) => list.map((x) => ({ ...c, [name]: x }))), [{}]);

/**
 * The parts with every part that varies looks rewritten. `errors` gets what cannot be done (too many combinations, no part of that name).
 */
export function lookVariants(parts: Parts, errors: string[]): Parts {
  const top: Parts = { ...parts };
  const walk = (level: Parts, at: string): Parts => {
    const out: Parts = { ...level };
    for (const [name, given] of Object.entries(level)) {
      const def: PartDef = given.parts ? { ...given, parts: walk(given.parts, `${at}.${name}.parts`) } : given;
      out[name] = def;
      const vary = typeof def.copies?.vary === 'object' ? (def.copies.vary as VaryDef) : null;
      const looks = Object.entries(vary?.colors ?? {}).filter(([, l]) => isLookList(l)) as [string, unknown[]][];
      if (!looks.length) continue;
      const where = `${at}.${name}.copies.vary.colors`;
      const choices = combos(looks);
      if (choices.length > MAX_VARIANTS) {
        errors.push(`${where}: ${choices.length} combinations of looks, ${MAX_VARIANTS} at most (shorten the lists)`);
        continue;
      }
      const found = new Set<string>();
      const shape: PartDef = bare(def);
      const variants = choices.map((choice, i) => {
        const made = dressed(name, shape, choice, out, top, found, new Set()).def;
        const id = `${name}_look${i + 1}`.slice(-30);
        out[id] = { ...made, hide: true };
        if (at === 'parts') top[id] = out[id];
        return id;
      });
      for (const [k] of looks) if (!found.has(k)) errors.push(`${where}: no part is called ${k} in what is copied`);
      const colors = Object.fromEntries(Object.entries(vary!.colors!).filter(([, l]) => !isLookList(l)));
      const placed = { ...def } as Record<string, unknown>;
      for (const k of ['recipe', 'look', 'wear', 'shading', 'edges', 'parts', 'use', 'terrain', 'node', 'params', 'wet'] as const) delete placed[k];
      out[name] = { ...(placed as PartDef), use: variants, copies: { ...def.copies!, vary: { ...vary!, colors: Object.keys(colors).length ? (colors as VaryDef["colors"]) : undefined } } };
    }
    return out;
  };
  return walk(parts, 'parts');
}
