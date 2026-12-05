import type { CrowdValue } from '../types';

/**
 * The top-down survival game ("Last Light"): pure steps for Walker, Horde, Auto Attack, Health, Gem Drops and the Game Timer.
 * Every node keeps its own state between frames (`keepsState`) and calls one of these with the frame's `dt`. World units are steps;
 * x to the right, y UP. Nothing here reads a clock or a random source: the same inputs in the same order give the same result.
 */

const MAX_DT = 0.05;
export const capDt = (seconds: number): number => Math.max(0, Math.min(MAX_DT, Number.isFinite(seconds) ? seconds : 0));
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/* ----------------------------------------------------------------------- */
/* Crowd value                                                              */
/* ----------------------------------------------------------------------- */

/** A crowd from parallel lists. The key is a cheap fingerprint (count and a sum), so equal keys mean equal lists for the cache. */
export function makeCrowd(x: number[], y: number[], v: number[], k: number[], id: number[], tag = ''): CrowdValue {
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += x[i] * 31.7 + y[i] * 17.3 + v[i] * 7.1 + k[i] * 3 + id[i] * 0.37;
  return { kind: 'crowd', n: x.length, x, y, v, k, id, key: `${tag}${x.length}:${sum.toFixed(3)}` };
}
export const emptyCrowd = (): CrowdValue => makeCrowd([], [], [], [], []);

/* ----------------------------------------------------------------------- */
/* Walker                                                                   */
/* ----------------------------------------------------------------------- */

export interface WalkerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Which way it faces, in degrees (0 = right, 90 = up). */
  face: number;
}
export interface WalkerSettings {
  speed: number;
  arena: number;
}
export const startWalker = (): WalkerState => ({ x: 0, y: 0, vx: 0, vy: 0, face: 90 });

/** One step. `ix`, `iy` are the stick (-1..1 each); `slow` 0..1 takes speed away (1 = cannot move). */
export function stepWalker(c: WalkerState | null, ix: number, iy: number, slow: number, s: WalkerSettings, rawDt: number): WalkerState {
  const w = c ?? startWalker();
  const dt = capDt(rawDt);
  let dx = Number.isFinite(ix) ? ix : 0;
  let dy = Number.isFinite(iy) ? iy : 0;
  const len = Math.hypot(dx, dy);
  if (len > 1) {
    dx /= len;
    dy /= len;
  }
  const top = s.speed * (1 - clamp(slow, 0, 1));
  const tx = dx * top;
  const ty = dy * top;
  // smooth: the speed eases toward the wanted one in about a tenth of a second
  const k = 1 - Math.exp(-dt * 14);
  let vx = w.vx + (tx - w.vx) * k;
  let vy = w.vy + (ty - w.vy) * k;
  let x = w.x + vx * dt;
  let y = w.y + vy * dt;
  const d = Math.hypot(x, y);
  const edge = Math.max(2, s.arena) - PLAYER_R;
  if (d > edge) {
    x = (x / d) * edge;
    y = (y / d) * edge;
    const out = (vx * x + vy * y) / edge; // speed pointing outward: lost at the wall
    if (out > 0) {
      vx -= (x / edge) * out;
      vy -= (y / edge) * out;
    }
  }
  let face = w.face;
  if (Math.hypot(tx, ty) > 0.1 * Math.max(0.01, s.speed)) face = (Math.atan2(ty, tx) * 180) / Math.PI;
  return { x, y, vx, vy, face };
}

/* ----------------------------------------------------------------------- */
/* Horde                                                                    */
/* ----------------------------------------------------------------------- */

export const PLAYER_R = 0.5;
/** Enemy kinds: crawler (the usual), brute (big, slow, tough), dart (small, quick, soft). */
export const KINDS = [
  { hp: 10, speed: 1, r: 0.45 },
  { hp: 40, speed: 0.6, r: 0.8 },
  { hp: 6, speed: 1.6, r: 0.32 },
] as const;
/** Gems each kind leaves behind. */
export const GEM_VALUE = [1, 3, 2] as const;

export interface HordeSettings {
  start: number;
  growth: number;
  waveLength: number;
  speed: number;
  toughness: number;
  seed: number;
  cap: number;
  spawnDistance: number;
}
export interface HordeState {
  t: number;
  nextId: number;
  acc: number;
  defeated: number;
  rng: number;
  x: number[];
  y: number[];
  hp: number[];
  /** Full health of each enemy (for the share left). */
  mx: number[];
  k: number[];
  id: number[];
}
export interface HordeStep {
  state: HordeState;
  touching: number;
  wave: number;
  fallen: { x: number[]; y: number[]; k: number[]; id: number[] };
}

export const waveAt = (t: number, waveLength: number): number => 1 + Math.floor(Math.max(0, t) / Math.max(1, waveLength));
/** How many enemies the wave calls for (the field fills up to this). */
export function wantedAt(wave: number, s: Pick<HordeSettings, 'start' | 'growth' | 'cap'>): number {
  const w = wave - 1;
  return Math.min(Math.max(1, s.cap), Math.round(s.start + s.growth * w * (1 + 0.08 * w)));
}

/** mulberry32 on a plain number state, so the state stays a plain value. Returns [0..1), next state. */
function rand(st: number): [number, number] {
  let a = (st + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, a];
}

export function startHorde(seed: number): HordeState {
  return { t: 0, nextId: 1, acc: 0, defeated: 0, rng: Math.floor(seed * 7919 + 12345) | 0, x: [], y: [], hp: [], mx: [], k: [], id: [] };
}

const kindFor = (wave: number, r: number): number => {
  const brute = wave >= 3 ? Math.min(0.25, 0.08 * (wave - 2)) : 0;
  const dart = wave >= 5 ? Math.min(0.2, 0.05 * (wave - 4)) : 0;
  if (r < dart) return 2;
  if (r < dart + brute) return 1;
  return 0;
};

/** One step of `rawDt` seconds. `hits` are damages by enemy id (from Auto Attack), `paused` freezes everything. */
export function stepHorde(prev: HordeState | null, tx: number, ty: number, hits: CrowdValue | null, paused: boolean, s: HordeSettings, rawDt: number): HordeStep {
  const dt = capDt(rawDt);
  const st: HordeState = prev
    ? { ...prev, x: prev.x.slice(), y: prev.y.slice(), hp: prev.hp.slice(), mx: prev.mx.slice(), k: prev.k.slice(), id: prev.id.slice() }
    : startHorde(s.seed);
  const fallen = { x: [] as number[], y: [] as number[], k: [] as number[], id: [] as number[] };
  const none = (): HordeStep => ({ state: st, touching: 0, wave: waveAt(st.t, s.waveLength), fallen });
  if (paused) return none();
  let rng = st.rng;
  const rnd = (): number => {
    const [v, n] = rand(rng);
    rng = n;
    return v;
  };
  const wave = waveAt(st.t + dt, s.waveLength);
  const ring = (): [number, number] => {
    const a = rnd() * Math.PI * 2;
    const d = s.spawnDistance + rnd() * 3;
    return [tx + Math.cos(a) * d, ty + Math.sin(a) * d];
  };
  const spawn = (n: number): void => {
    for (let i = 0; i < n; i++) {
      const [x, y] = ring();
      const k = kindFor(wave, rnd());
      st.x.push(x);
      st.y.push(y);
      st.k.push(k);
      const full = KINDS[k].hp * s.toughness * (1 + 0.1 * (wave - 1));
      st.hp.push(full);
      st.mx.push(full);
      st.id.push(st.nextId++);
    }
  };
  // the first frame: the opening group is already out there
  if (!prev) spawn(Math.min(s.cap, Math.max(0, Math.round(s.start))));

  // damage from last frame's attack (matched by id: an enemy that is already gone is skipped)
  if (hits && hits.n > 0) {
    const dmg = new Map<number, number>();
    for (let i = 0; i < hits.n; i++) dmg.set(hits.id[i], (dmg.get(hits.id[i]) ?? 0) + hits.v[i]);
    for (let i = st.x.length - 1; i >= 0; i--) {
      const d = dmg.get(st.id[i]);
      if (d === undefined) continue;
      st.hp[i] -= d;
      if (st.hp[i] <= 0) {
        fallen.x.push(st.x[i]);
        fallen.y.push(st.y[i]);
        fallen.k.push(st.k[i]);
        fallen.id.push(st.id[i]);
        st.x.splice(i, 1);
        st.y.splice(i, 1);
        st.hp.splice(i, 1);
        st.mx.splice(i, 1);
        st.k.splice(i, 1);
        st.id.splice(i, 1);
        st.defeated++;
      }
    }
  }

  // more come while the field is thinner than the wave calls for
  const want = wantedAt(wave, s);
  if (st.x.length < want) {
    st.acc += 40 * dt;
    const n = Math.min(Math.floor(st.acc), want - st.x.length);
    if (n > 0) {
      spawn(n);
      st.acc -= n;
    }
  } else st.acc = 0;

  // walk toward the target, stop at its edge
  const speedUp = 1 + Math.min(0.5, 0.03 * (wave - 1));
  const n = st.x.length;
  for (let i = 0; i < n; i++) {
    const kd = KINDS[st.k[i]];
    let dx = tx - st.x[i];
    let dy = ty - st.y[i];
    const d = Math.hypot(dx, dy);
    if (d > s.spawnDistance + 14) {
      const [x, y] = ring(); // wandered off: come back in from the edge
      st.x[i] = x;
      st.y[i] = y;
      continue;
    }
    const stop = (PLAYER_R + kd.r) * 0.9;
    if (d > stop) {
      const step = Math.min(d - stop, s.speed * kd.speed * speedUp * dt);
      dx /= d;
      dy /= d;
      st.x[i] += dx * step;
      st.y[i] += dy * step;
    }
  }
  // push apart a little so they do not stack on one spot
  const give = Math.min(1, 14 * dt) * 0.5;
  for (let i = 0; i < n; i++) {
    const ri = KINDS[st.k[i]].r;
    for (let j = i + 1; j < n; j++) {
      const dx = st.x[j] - st.x[i];
      if (dx > 1.8 || dx < -1.8) continue;
      const dy = st.y[j] - st.y[i];
      const min = (ri + KINDS[st.k[j]].r) * 0.85;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min) continue;
      let d = Math.sqrt(d2);
      let ux: number;
      let uy: number;
      if (d < 1e-4) {
        const a = (i * 2.399963 + j) % (Math.PI * 2); // exactly on top of each other: any direction, but the same every time
        ux = Math.cos(a);
        uy = Math.sin(a);
        d = 0;
      } else {
        ux = dx / d;
        uy = dy / d;
      }
      const push = (min - d) * give;
      st.x[i] -= ux * push;
      st.y[i] -= uy * push;
      st.x[j] += ux * push;
      st.y[j] += uy * push;
    }
  }
  // the player is solid too: nobody sits inside the hero
  let touching = 0;
  for (let i = 0; i < n; i++) {
    const kd = KINDS[st.k[i]];
    const dx = st.x[i] - tx;
    const dy = st.y[i] - ty;
    const d = Math.hypot(dx, dy);
    const stop = (PLAYER_R + kd.r) * 0.9;
    if (d < stop && d > 1e-4) {
      st.x[i] = tx + (dx / d) * stop;
      st.y[i] = ty + (dy / d) * stop;
    }
    if (d < stop + 0.14) touching++;
  }
  st.t += dt;
  st.rng = rng;
  return { state: st, touching, wave, fallen };
}

export function enemiesOf(st: HordeState): CrowdValue {
  return makeCrowd(st.x.slice(), st.y.slice(), st.hp.map((h, i) => h / st.mx[i]), st.k.slice(), st.id.slice(), 'e');
}

/* ----------------------------------------------------------------------- */
/* Auto Attack                                                              */
/* ----------------------------------------------------------------------- */

export type AttackStyle = 'blades' | 'shots' | 'pulse';
export interface AttackSettings {
  style: AttackStyle;
  damage: number;
  rate: number;
  range: number;
  count: number;
  /** Strength from gems collected: more damage and a little more reach. */
  power: number;
}
export interface AttackState {
  ang: number;
  cool: number;
  /** Shots seen on screen: where they landed and how much life is left (1 = fresh). */
  tracers: { x: number; y: number; life: number }[];
  /** The pulse ring's radius while it is spreading, or -1. */
  ring: number;
}
export const BLADE_SPIN = 4.2;
export const BLADE_HIT = 0.75;
const PULSE_SECONDS = 0.38;
export const startAttack = (): AttackState => ({ ang: 0, cool: 0.3, tracers: [], ring: -1 });

/** Reach of each style for these settings (what Draw Arena needs too). */
export function reachOf(s: Pick<AttackSettings, 'style' | 'range' | 'power'>): number {
  const r = s.range * (1 + Math.min(0.5, 0.04 * Math.sqrt(Math.max(0, s.power))));
  return s.style === 'blades' ? r * 0.3 : s.style === 'shots' ? r * 1.3 : r * 0.8;
}
export const damageOf = (s: Pick<AttackSettings, 'damage' | 'power'>): number => s.damage * (1 + 0.25 * Math.sqrt(Math.max(0, s.power)));

export interface AttackStep {
  state: AttackState;
  hits: CrowdValue;
  /** What to draw. k 0 = a blade at (x, y); k 1 = a shot that landed at (x, y); k 2 = a ring around (x, y) of radius v. v is the size, id the life left (0..1000). */
  shots: CrowdValue;
}

export function stepAttack(prev: AttackState | null, fx: number, fy: number, enemies: CrowdValue | null, s: AttackSettings, rawDt: number): AttackStep {
  const dt = capDt(rawDt);
  const st: AttackState = prev ? { ...prev, tracers: prev.tracers.map((t) => ({ ...t })) } : startAttack();
  const hx: number[] = [];
  const hy: number[] = [];
  const hv: number[] = [];
  const hk: number[] = [];
  const hid: number[] = [];
  const sx: number[] = [];
  const sy: number[] = [];
  const sv: number[] = [];
  const sk: number[] = [];
  const sid: number[] = [];
  const dmg = damageOf(s);
  const reach = reachOf(s);
  const en = enemies && enemies.n > 0 ? enemies : null;
  const hit = (i: number, amount: number): void => {
    hx.push(en!.x[i]);
    hy.push(en!.y[i]);
    hv.push(amount);
    hk.push(en!.k[i]);
    hid.push(en!.id[i]);
  };
  if (s.style === 'blades') {
    st.ang += BLADE_SPIN * dt;
    const b = Math.max(1, Math.round(s.count));
    const bx: number[] = [];
    const by: number[] = [];
    for (let j = 0; j < b; j++) {
      const a = st.ang + (j * Math.PI * 2) / b;
      bx.push(fx + Math.cos(a) * reach);
      by.push(fy + Math.sin(a) * reach);
      sx.push(bx[j]);
      sy.push(by[j]);
      sv.push(BLADE_HIT);
      sk.push(0);
      sid.push(1000);
    }
    if (en) {
      const per = dmg * s.rate * dt;
      for (let i = 0; i < en.n; i++) {
        const lim = BLADE_HIT + KINDS[en.k[i]].r;
        for (let j = 0; j < b; j++) {
          const dx = en.x[i] - bx[j];
          const dy = en.y[i] - by[j];
          if (dx * dx + dy * dy < lim * lim) {
            hit(i, per);
            break;
          }
        }
      }
    }
  } else if (s.style === 'shots') {
    st.cool -= dt;
    if (st.cool <= 0) {
      st.cool = Math.max(st.cool + 1 / Math.max(0.1, s.rate), 0.02);
      if (en) {
        const near: [number, number][] = [];
        for (let i = 0; i < en.n; i++) {
          const d = Math.hypot(en.x[i] - fx, en.y[i] - fy);
          if (d <= reach) near.push([d, i]);
        }
        near.sort((a, b) => a[0] - b[0] || en.id[a[1]] - en.id[b[1]]);
        const m = Math.min(near.length, Math.max(1, Math.round(s.count)));
        for (let j = 0; j < m; j++) {
          const i = near[j][1];
          hit(i, dmg);
          st.tracers.push({ x: en.x[i], y: en.y[i], life: 1 });
        }
      }
    }
    st.tracers = st.tracers.filter((t) => (t.life -= dt / 0.16) > 0).slice(-24);
    for (const t of st.tracers) {
      sx.push(t.x);
      sy.push(t.y);
      sv.push(0);
      sk.push(1);
      sid.push(Math.round(t.life * 1000));
    }
  } else {
    let from = st.ring;
    if (from < 0) {
      st.cool -= dt;
      if (st.cool <= 0) {
        st.cool = Math.max(st.cool + 1 / Math.max(0.1, s.rate), PULSE_SECONDS);
        from = 0;
      }
    }
    if (from >= 0) {
      const to = Math.min(reach, from + (reach / PULSE_SECONDS) * dt);
      if (en) {
        for (let i = 0; i < en.n; i++) {
          const d = Math.hypot(en.x[i] - fx, en.y[i] - fy) - KINDS[en.k[i]].r * 0.5;
          if ((d > from || (from === 0 && d >= 0)) && d <= to) hit(i, dmg);
        }
      }
      st.ring = to >= reach ? -1 : to;
      sx.push(fx);
      sy.push(fy);
      sv.push(to);
      sk.push(2);
      sid.push(Math.round(1000 * (1 - to / Math.max(0.01, reach)) ** 0.6));
    }
  }
  return { state: st, hits: makeCrowd(hx, hy, hv, hk, hid, 'h'), shots: makeCrowd(sx, sy, sv, sk, sid, 's') };
}

/* ----------------------------------------------------------------------- */
/* Health                                                                   */
/* ----------------------------------------------------------------------- */

export interface HealthState {
  hp: number;
  dead: boolean;
}
export interface HealthSettings {
  max: number;
  /** Health lost each second for each 1 on the Damage input. */
  perSecond: number;
}

export function stepHealth(prev: HealthState | null, damage: number, heal: number, s: HealthSettings, rawDt: number): HealthState {
  const max = Math.max(1, s.max);
  const c = prev ?? { hp: max, dead: false };
  if (c.dead) return { hp: 0, dead: true };
  const dt = capDt(rawDt);
  const d = Math.max(0, Number.isFinite(damage) ? damage : 0) * s.perSecond;
  const h = Math.max(0, Number.isFinite(heal) ? heal : 0);
  const hp = clamp(Math.min(c.hp, max) + (h - d) * dt, 0, max);
  return { hp, dead: hp <= 0 };
}

/* ----------------------------------------------------------------------- */
/* Gem Drops                                                                */
/* ----------------------------------------------------------------------- */

export interface GemState {
  nextId: number;
  total: number;
  x: number[];
  y: number[];
  v: number[];
  id: number[];
}
export interface GemSettings {
  /** Gems closer than this fly to you. */
  pull: number;
  max: number;
}
export const GRAB_R = 0.8;

export function stepGems(prev: GemState | null, px: number, py: number, fallen: CrowdValue | null, s: GemSettings, rawDt: number): GemState {
  const dt = capDt(rawDt);
  const g: GemState = prev ? { ...prev, x: prev.x.slice(), y: prev.y.slice(), v: prev.v.slice(), id: prev.id.slice() } : { nextId: 1, total: 0, x: [], y: [], v: [], id: [] };
  if (fallen) {
    for (let i = 0; i < fallen.n; i++) {
      g.x.push(fallen.x[i]);
      g.y.push(fallen.y[i]);
      g.v.push(GEM_VALUE[fallen.k[i]] ?? 1);
      g.id.push(g.nextId++);
    }
  }
  const keep = { x: [] as number[], y: [] as number[], v: [] as number[], id: [] as number[] };
  for (let i = 0; i < g.x.length; i++) {
    let x = g.x[i];
    let y = g.y[i];
    const dx = px - x;
    const dy = py - y;
    const d = Math.hypot(dx, dy);
    if (d < GRAB_R) {
      g.total += g.v[i];
      continue;
    }
    if (d < s.pull) {
      const sp = (5 + 14 * (1 - d / s.pull)) * dt;
      x += (dx / d) * Math.min(d, sp);
      y += (dy / d) * Math.min(d, sp);
    }
    keep.x.push(x);
    keep.y.push(y);
    keep.v.push(g.v[i]);
    keep.id.push(g.id[i]);
  }
  const over = Math.max(0, keep.x.length - Math.max(1, s.max)); // too many on the ground: the oldest fade away
  return { nextId: g.nextId, total: g.total, x: keep.x.slice(over), y: keep.y.slice(over), v: keep.v.slice(over), id: keep.id.slice(over) };
}

export function gemsOf(g: GemState): CrowdValue {
  return makeCrowd(g.x.slice(), g.y.slice(), g.v.slice(), g.v.map(() => 0), g.id.slice(), 'g');
}
