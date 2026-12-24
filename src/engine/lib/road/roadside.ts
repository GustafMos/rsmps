/**
 * The big events of the Endless Road: tunnels, giant pictures in the sky, a train, a plane, a falling figure and cut-out
 * figures beside the road. Where they are and how they move; `roadside-draw.ts` draws them. Pure: on a live page the little
 * that must be remembered (figures knocked over, the bouncing faller) goes through `step`.
 *
 * A project's events stand in its own stretch of road, so everything follows from the distance driven and the time.
 */
import type { parseEvents } from './events';
import { AT, ease, hash, mod, type Road } from './scene';

export type Events = ReturnType<typeof parseEvents>;

const CELL = 8;
const TAU = Math.PI * 2;
export const TUNNEL = 232;
/** The road is straight and clear this far before the billboard, so the tunnel ends here. */
const TUNNEL_GAP = 64;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export type SkyKind = 'badge' | 'spin' | 'float' | 'sit';
/** Height (m, at 500 m), place (parts of that distance) and ring colour of each kind of sky picture. */
export const SKY: Record<SkyKind, { h: number; x: number; y: number; shape: number; halo: [number, number, number] }> = {
  badge: { h: 135, x: 0.26, y: 0.25, shape: 1, halo: [1, 0.8, 0.07] },
  spin: { h: 190, x: 0, y: 0.22, shape: 2, halo: [1, 0.31, 0.85] },
  float: { h: 120, x: 0.24, y: 0.24, shape: 0, halo: [0, 0, 0] },
  sit: { h: 208, x: -0.2, y: 0.14, shape: 0, halo: [0, 0, 0] },
};

export interface Tunnel {
  /** Metres ahead of the car of the way in, and how long it is. */
  d: number;
  length: number;
  rainbow: boolean;
  /** Cut-out (0 = the first) it is entered through; -1 = none. */
  face: number;
}
export interface Figure {
  key: number;
  /** Which cut-out, its height, the distance along the road and across it. */
  n: number;
  h: number;
  s: number;
  x: number;
}
export interface Flyer extends Figure {
  y: number;
  vs: number;
  vx: number;
  vy: number;
  rx: number;
  rz: number;
  wx: number;
  wz: number;
  life: number;
}
export interface Faller {
  s: number;
  x: number;
  y: number;
  v: number;
  r: number;
}
export interface RoadsideState {
  s: number;
  seconds: number;
  /** Figures knocked over: key and place. They stand again once the car is far away. */
  gone: [number, number][];
  flyers: Flyer[];
  faller: Faller | null;
}

export interface Scene {
  tunnels: Tunnel[];
  sky: { n: number; kind: SkyKind; rise: number } | null;
  /** Metres ahead of the first car of the train, and which project's pictures are in its windows. */
  train: { d: number; item: number } | null;
  plane: { n: number; d: number; x: number; y: number } | null;
  /** Which cut-out falls here (null = no faller), and where it is without a memory. */
  fall: { n: number; pure: Faller[] } | null;
  figures: Figure[];
}

export interface PlanInput {
  count: number;
  drive: boolean;
  position: number;
  phase: number;
  loopSeconds: number;
}

const number = (v: string | undefined, d = -1): number => {
  const n = Math.round(Number(v));
  return n >= 1 ? n - 1 : d;
};

/** Where the events are this frame, and the road made ready for them: straight and empty inside a tunnel. */
export function dressRoad(road: Road, events: Events, o: PlanInput): Scene {
  const n = Math.max(1, o.count);
  const at = road.layout;
  const s = road.s;
  const here = Math.floor(mod(o.position, n));
  const itemOf = (j: number) => (o.drive ? here : mod(j, n));
  const find = (j: number, word: string) => events[itemOf(j)]?.find((e) => e.word === word);
  const seconds = o.phase * o.loopSeconds;
  /** An angle that turns about `rate` radians a second and closes with the loop. */
  const turn = (rate: number) => o.phase * TAU * Math.max(1, Math.round((rate * o.loopSeconds) / TAU));

  /* tunnels: in the way in to their project when that is long enough, else before its billboard */
  const tunnels: Tunnel[] = [];
  const spans: [number, number][] = [];
  let straight = 0;
  for (let j = at.at(s) - 1; j <= at.at(s + 520) + 1; j++) {
    const e = find(j, 'tunnel');
    if (!e) continue;
    const roomy = at.lead(j) >= TUNNEL + 8;
    const length = roomy ? TUNNEL : clamp(at.len(j) - 94, 40, TUNNEL);
    const d = (roomy ? at.start(j) : at.start(j) + at.place(j, AT.hero) - TUNNEL_GAP - length) - s;
    if (d > 500 || d < -length - 100) continue;
    const rainbow = e.args.includes('rainbow');
    tunnels.push({ d, length, rainbow, face: rainbow ? -1 : number(e.args.find((a) => a !== 'rings')) });
    spans.push([d, d + length]);
    straight = Math.max(straight, ease(-160, -60, -d) * (1 - ease(0, 80, -d - length)));
  }
  const inside = (d: number, pad = 0) => spans.some(([a, b]) => d > a - pad && d < b + pad);
  if (spans.length) {
    road.curve = [road.curve[0] * (1 - straight), road.curve[1] * (1 - straight)];
    // the name sign of a tunnel's project stands after the way out
    const moved: [number, number][] = [];
    for (const sign of road.signs) {
      const span = spans.find(([a, b]) => sign.d > a - 4 && sign.d < b + 4);
      if (!span) continue;
      moved.push([sign.d, span[1] + 12]);
      sign.d = span[1] + 12;
    }
    for (const [kind, list] of Object.entries(road.props)) {
      const kept: number[] = [];
      for (let i = 0; i < list.length; i += 12) {
        const m = list.slice(i, i + 12);
        const gantry = kind === 'block' && moved.find(([from]) => Math.abs(-m[11] - from - 0.3) < 0.01 || Math.abs(-m[11] - from - 0.25) < 0.01);
        if (gantry) m[11] -= gantry[1] - gantry[0];
        else if (inside(-m[11], 4)) continue;
        kept.push(...m);
      }
      road.props[kind] = kept;
    }
    road.boards = road.boards.filter((b) => !inside(b.d, 4));
    // the camera stays in the tube
    const eye = road.camera.eye;
    if (spans.some(([a, b]) => a < 0 && b > -8) && Math.abs(eye[0]) > 6) {
      const dx = clamp(eye[0], -6, 6) - eye[0];
      const vp = new Float32Array(road.camera.vp);
      for (let r = 0; r < 4; r++) vp[12 + r] -= dx * vp[r];
      road.camera = { ...road.camera, vp, eye: [eye[0] + dx, eye[1], eye[2]] };
    }
  }

  /* the sky picture of the road a little ahead; it rises as its stretch begins and sinks as it ends */
  let sky: Scene['sky'] = null;
  const ja = at.at(s + 60);
  const up = find(ja, 'sky');
  if (up && road.park <= 0.5) {
    const same = (j: number) => find(j, 'sky')?.args.join(' ') === up.args.join(' ');
    const kind = up.args.find((a): a is SkyKind => a in SKY) ?? 'badge';
    const inT = same(ja - 1) ? 1 : clamp((s - at.start(ja) + 60) / 200, 0, 1);
    const out = same(ja + 1) ? 1 : clamp((at.start(ja + 1) - s) / 160, 0, 1);
    const rise = 1 - (1 - Math.min(inT, out)) ** 3;
    if (rise > 0.02) sky = { n: number(up.args.find((a) => Number(a) >= 1), 0), kind, rise };
    // a badge takes the sun's place
    if (kind === 'badge') road.air.sunSize *= 1 - rise;
  }

  /* train, plane and faller: each near its own stretch */
  let train: Scene['train'] = null;
  let plane: Scene['plane'] = null;
  let fall: Scene['fall'] = null;
  for (let j = at.at(s) - 1; j <= at.at(s) + 2; j++) {
    const [from, P] = [at.start(j), at.len(j)];
    const rel = from + 60 - s;
    if (!train && find(j, 'train') && rel < 260 && rel > -(P - 40)) {
      const rounds = Math.max(1, Math.round((o.loopSeconds * 9) / 140));
      train = { d: ((o.phase * rounds) % 1) * 140 - 50 + Math.max(0, rel), item: itemOf(j) };
    }
    const p = find(j, 'plane');
    const fd = from + Math.min(260, P * 0.75) - s;
    if (!plane && p && fd < 330 && fd > -120) {
      const d = fd * 1.6 + 30;
      if (d > -10) plane = { n: number(p.args[0]), d, x: Math.sin(turn(0.7)) * 3, y: 13 + Math.max(0, d) * 0.05 + Math.sin(turn(2)) * 0.5 };
    }
    const f = find(j, 'fall');
    if (!fall && f && from - s < 60 && from + P > s) {
      // without a memory: one every 80 m, hopping in place
      const pure: Faller[] = [];
      for (let k = Math.ceil((s - from - 5) / 80); k <= (s - from + 160) / 80; k++) {
        const place = from + k * 80;
        if (place >= from + P) break;
        const rounds = Math.max(1, Math.round(o.loopSeconds / 1.5));
        const u = (o.phase * rounds + hash(k)) % 1;
        pure.push({ s: place, x: hash(k, 7) < 0.5 ? -1 : 1, y: 2.4 + 22.4 * u * (1 - u), v: 0, r: u * TAU });
      }
      fall = { n: number(f.args[0]), pure };
    }
  }

  /* cut-outs on sticks, cell by cell, clear of the billboards */
  const figures: Figure[] = [];
  const cells = Math.round(road.period / CELL);
  const all = Math.round(road.length / CELL);
  const base = Math.floor(s / CELL);
  for (let c = -3; c < 40; c++) {
    const abs = base + c;
    const j = at.at(abs * CELL);
    const e = find(j, 'figures');
    if (!e) continue;
    const often = e.args.indexOf('often');
    const chance = often >= 0 ? clamp(Number(e.args[often + 1]) || 0, 0, 1) : 0.09;
    const list = (often >= 0 ? e.args.slice(0, often) : e.args).map((a) => a.split(':')).filter(([v]) => Number(v) >= 1);
    if (!list.length || inside(abs * CELL - s)) continue;
    const i = mod(abs, cells);
    const local = abs * CELL - at.start(j);
    const heroRight = o.drive || itemOf(j) % 2 === 0 ? 1 : 0;
    for (let right = 0; right < 2; right++) {
      const hidden = [AT.before, AT.hero, AT.after].some((a) => (a === AT.hero ? heroRight : 1 - heroRight) === right && local >= at.place(j, a) - 40 && local <= at.place(j, a) + 8);
      if (hidden || hash(i * 2 + right, 91) >= chance) continue;
      const [which, tall] = list[Math.floor(hash(i, 17 + right) * list.length)];
      const h = clamp(Number(tall) || 3.2 + hash(Number(which)) * 1.4, 0.5, 20);
      figures.push({ key: mod(abs, all) * 2 + right, n: number(which, 0), h, s: abs * CELL, x: (right ? 1 : -1) * (9.2 + hash(i, 33 + right) ** 2 * 7) });
    }
  }
  return { tunnels, sky, train, plane, fall, figures };
}

/** How figures stand at `seconds`: they sway and breathe. */
export function sway(f: Figure, o: { phase: number; loopSeconds: number }): { lean: number; tall: number } {
  const turn = (rate: number) => o.phase * TAU * Math.max(1, Math.round((rate * o.loopSeconds) / TAU));
  return { lean: Math.sin(turn(3.2) + f.s * 0.7) * 0.09, tall: 1 + Math.sin(turn(6) + f.s) * 0.025 };
}

/**
 * One frame of memory on a live page: the car at `carX`, `s` metres along the road at `v` m/s, hits the figures it drives
 * through, what flies comes down again, and the faller bounces on. Always a new state.
 */
export function step(
  state: RoadsideState | null,
  carX: number,
  s: number,
  v: number,
  dt: number,
  around: { figures: Figure[]; length: number; fall: boolean; narrow: boolean; seconds: number },
): RoadsideState {
  const L = around.length;
  const wrap = (d: number) => mod(d + L / 2, L) - L / 2;
  const gone = (state?.gone ?? []).filter(([, at]) => Math.abs(wrap(at - s)) < Math.min(400, L * 0.45));
  const flyers: Flyer[] = [];
  for (const f of state?.flyers ?? []) {
    const n = { ...f, life: f.life - dt, vy: f.vy - 26 * dt };
    if (n.life <= 0) continue;
    n.y += n.vy * dt;
    n.s += n.vs * dt;
    n.x += n.vx * dt;
    n.rx += n.wx * dt;
    n.rz += n.wz * dt;
    if (n.y < 0.2 && n.vy < 0) {
      n.y = 0.2;
      n.vy *= -0.45;
      n.vs *= 0.7;
      n.wx *= 0.6;
      n.wz *= 0.6;
    }
    flyers.push(n);
  }
  // the stretch of road covered since the last frame (a jump, as on a pull over, hits nothing)
  const ds = state ? wrap(s - state.s) : 0;
  const swept = Math.abs(ds) < 30 ? ds : 0;
  for (const f of around.figures) {
    const rel = wrap(f.s - (s - swept));
    if (rel < Math.min(0, swept) - 1.8 || rel > Math.max(0, swept) + 1.8 || Math.abs(f.x - carX) >= 1.6) continue;
    if (!state || gone.some(([k]) => k === f.key)) continue;
    gone.push([f.key, f.s]);
    const r = (k: number) => hash(f.key, k);
    const speed = Math.max(0, v);
    flyers.push({ ...f, y: 0.5, vs: speed * (1.1 + r(1) * 0.3) + 8, vx: (f.x - carX) * 5 + (r(2) - 0.5) * 8, vy: 9 + r(3) * 6 + speed * 0.1, rx: 0, rz: 0, wx: -6 - r(4) * 8, wz: (r(5) - 0.5) * 12, life: 2.4 });
    if (flyers.length > 12) flyers.shift();
  }
  let faller: Faller | null = null;
  if (around.fall) {
    let p = state?.faller;
    if (!p || wrap(p.s - s) < -5 || wrap(p.s - s) > 160) {
      const at = s + 75;
      p = { s: at, x: hash(Math.floor(at)) < 0.5 ? -1 : 1, y: 34, v: 0, r: 0 };
    }
    let fv = p.v - 20 * dt;
    let y = p.y + fv * dt;
    const r = p.r + dt * (y > 4 ? 3 : 0.5);
    if (y < 2.4) {
      y = 2.4;
      fv = Math.abs(fv) * 0.72;
      if (fv < 7) fv = 15;
    }
    faller = { s: p.s, x: p.x, y, v: fv, r };
  }
  return { s, seconds: around.seconds, gone, flyers, faller };
}
