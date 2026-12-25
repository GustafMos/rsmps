/**
 * Flower Net on a live page with "its own springs": the net is a body that remembers. Buds hang on soft leashes, cords sag and
 * wobble and can be plucked, flowers spring open and snap shut, the ground colour sweeps over, a thing can be pulled about.
 * The state is a plain value, new every step; a null state stands everything where it belongs at once.
 */
import { CREAM, INK, PETALS, choreograph, clamp, flowerOf, hex, lerp, smooth, type Flower, type Layout, type Net, type Posed, type Seen } from './graph';
import { bez, frameLayout, insetOf, ringLayout, wordsOf, zOf, type Ball, type Bud, type Cord, type Rgb, type Scene, type SceneInput, type Screen, type Word } from './scene';
import { MAX_BALLS, MAX_CORDS } from './shaders';

export interface LiveIn {
  net: Net;
  layout: Layout;
  W: number;
  H: number;
  tall: boolean;
  /** -1 nothing open, a project, or (from the number of projects up) a knot. */
  focus: number;
  open: number;
  openItem: number;
  aspects: number[];
  /** Seconds, and since the last step (0 with a null state). */
  dt: number;
  /** The mouse or finger in page units, whether it points at all, and whether it is held down. */
  px: number;
  py: number;
  pointing: boolean;
  press: number;
  /** The thing being pulled, or -1. */
  grab: number;
  panX: number;
  panY: number;
  yaw: number;
  pitch: number;
  zoom: number;
  sway: number;
  clear: [number, number];
  ground: string;
  /** The big name behind the buds, one word a line. */
  name: string[];
  /** Takes the big name away. */
  nameAway?: boolean;
  /** Width of a written line in page units. */
  measure: SceneInput['measure'];
  /** The page's clock, kept in the state. */
  seconds?: number;
}

interface Body {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ox: number;
  oy: number;
  ovx: number;
  ovy: number;
  o: number;
  ov: number;
  big: number;
  bigv: number;
  sc: number;
  dim: number;
  /** As last seen on the page. */
  sx: number;
  sy: number;
}
interface Rope {
  mx: number;
  my: number;
  vx: number;
  vy: number;
  amp: number;
  phase: number;
  show: number;
  fade: number;
  bead: number;
}

export interface LiveState {
  time: number;
  seconds: number;
  tall: boolean;
  bodies: Body[];
  ropes: Rope[];
  ground: { base: Rgb; wave: Rgb; x: number; y: number; t: number; hex: string };
  nameAlpha: number;
  px: number;
  py: number;
  held: boolean;
  grab: number;
  gx: number;
  gy: number;
}

const D = 40;
const HUB_ARTIST = '#ffd9a0';
const HUB_ROLE = '#ff9ad2';

/** Where a hub view puts things: the knot large in the middle, its projects round it (two columns on a phone if many). */
function hubTargets(net: Net, hub: number, seen: readonly Seen[], W: number, H: number, tall: boolean, S: number, zoom: number, grow: number): Posed[] {
  const out: Posed[] = seen.map((n) => ({ x: n.x, y: n.y, o: 0, sc: 0.45, dim: 0.86, big: 0 }));
  const m = net.nodes[hub].members;
  const c = m.length;
  const two = tall && c > 6;
  const cy = tall ? H * 0.5 : H * 0.52;
  Object.assign(out[hub], { x: W / 2, y: two ? H - 46 : cy, sc: 1.8, dim: 0 });
  const small = tall ? Math.min(46, ((H - 200) / Math.ceil(c / 2)) * 0.27) : Math.min(62, 420 / c + 20);
  m.forEach((i, k) => {
    const p = out[i];
    Object.assign(p, { dim: 0, o: 0.82, sc: small / (net.nodes[i].r * S * zoom * seen[i].pf * grow) });
    if (two) {
      const gap = (H - 190) / Math.ceil(c / 2);
      p.x = W * (k & 1 ? 0.75 : 0.25);
      p.y = 100 + gap * (k >> 1) + gap * 0.42;
    } else {
      const a = (k / c) * Math.PI * 2 - Math.PI / 2 + (c === 2 && !tall ? Math.PI / 2 : 0);
      p.x = W / 2 + Math.cos(a) * (tall ? W * 0.3 : Math.min(W * 0.37, H * 0.72));
      p.y = cy + Math.sin(a) * (tall ? H * 0.29 : H * 0.335);
    }
  });
  return out;
}

/** Does the segment from p to q cross the one from a to b? */
export function crosses(px: number, py: number, qx: number, qy: number, ax: number, ay: number, bx: number, by: number): boolean {
  const d = (qx - px) * (by - ay) - (qy - py) * (bx - ax);
  if (!d) return false;
  const t = ((ax - px) * (by - ay) - (ay - py) * (bx - ax)) / d;
  const u = ((ax - px) * (qy - py) - (ay - py) * (qx - px)) / d;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

export function liveScene(last: LiveState | null, s: LiveIn): { state: LiveState; scene: Scene } {
  const { net: g, layout: lay, W, H, tall, sway } = s;
  const n = g.films;
  const count = g.nodes.length;
  const fresh = !last || last.bodies.length !== count || last.tall !== tall || last.ropes.length !== g.edges.length;
  const dt = fresh ? 0 : clamp(s.dt, 0, 0.1);
  const time = (fresh ? (last?.time ?? (s.dt > 0 ? 0 : 60)) : last.time) + dt;
  const steps = fresh ? 1 : Math.max(1, Math.ceil(dt * 60 - 0.01));
  const h = dt / steps;
  const zoom = s.zoom;
  const fit = tall ? { fx: 1, fy: 0.84, cy: 0.505 } : { fx: 0.97, fy: 0.9, cy: 0.515 };
  const S = Math.min((fit.fx * W) / lay.w, (fit.fy * H) / lay.h);
  const cyy = H * fit.cy;
  const seeds = g.nodes.map((_, i) => (i * 0.618034) % 1);
  const open = clamp(s.open, 0, 1);
  const item = ((Math.round(s.openItem) % n) + n) % n;
  const focus = open > 0.001 ? item : s.focus >= count ? -1 : Math.round(s.focus);
  const film = focus >= 0 && focus < n ? focus : -1;
  const hub = focus >= n ? focus : -1;
  const ramp = smooth(clamp(time / 3, 0, 1)) * sway;

  const bodies: Body[] = g.nodes.map((_, i) =>
    fresh
      ? { x: lay.pos[i][0], y: lay.pos[i][1], z: lay.pos[i][2], vx: 0, vy: 0, vz: 0, ox: 0, oy: 0, ovx: 0, ovy: 0, o: 0, ov: 0, big: 0, bigv: 0, sc: 1, dim: 0, sx: 0, sy: 0 }
      : { ...last.bodies[i] },
  );
  const ropes: Rope[] = g.edges.map((e, i) => (fresh ? { mx: 0, my: 0, vx: 0, vy: 0, amp: 0, phase: 0, show: e.extra ? 0 : 1, fade: 0, bead: (i * 0.37) % 1 } : { ...last.ropes[i] }));

  // the composed view: the mouse turns it a little only while nothing is open
  const lean = film < 0 && hub < 0 && s.pointing && s.press < 0.5 ? (s.px / W - 0.5) * 0.22 : 0;
  const yaw = s.yaw + Math.sin(time * 0.23) * 0.2 * ramp + lean * sway;
  const pitch = s.pitch + Math.sin(time * 0.17) * 0.06 * ramp;
  const [cosY, sinY, cosP, sinP] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  const panX = s.panX * (1 - open);
  const panY = s.panY * (1 - open);
  const zm = lerp(zoom, 1, open);
  const project = (b: Body): Seen => {
    const x1 = b.x * cosY + b.z * sinY;
    const z1 = -b.x * sinY + b.z * cosY;
    const y1 = b.y * cosP - z1 * sinP;
    const z2 = b.y * sinP + z1 * cosP;
    const pf = D / (D - clamp(z2, -30, 30));
    return { x: W / 2 + x1 * S * zm * pf + panX, y: cyy + y1 * S * zm * pf + panY, z: z2, pf };
  };

  const grab = s.grab >= 0 && s.grab < count && s.grab !== film ? s.grab : -1;
  let seen: Seen[] = [];
  let posed: Posed[] = [];
  const fl: Flower = flowerOf(W, H, tall, s.aspects[film >= 0 ? film : 0] ?? 1.6);
  for (let step = 0; step < steps; step++) {
    // the net itself: each body on a soft leash, cords pulling, a slow breath
    if (h > 0) {
      bodies.forEach((b, i) => {
        const seed = seeds[i];
        b.vx += (lay.pos[i][0] + Math.sin(time * 0.7 + seed * 40) * 0.22 * sway - b.x) * 6 * h;
        b.vy += (lay.pos[i][1] + Math.cos(time * 0.83 + seed * 70) * 0.22 * sway - b.y) * 6 * h;
        b.vz += (lay.pos[i][2] + Math.sin(time * 0.51 + seed * 90) * 0.5 * sway - b.z) * 6 * h;
      });
      for (const e of g.edges) {
        if (e.extra) continue;
        const a = bodies[e.a];
        const b = bodies[e.b];
        const rest = Math.hypot(lay.pos[e.a][0] - lay.pos[e.b][0], lay.pos[e.a][1] - lay.pos[e.b][1], lay.pos[e.a][2] - lay.pos[e.b][2]);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dy, dz) || 1;
        const k = ((d - rest) / d) * (e.kind === 2 ? 1 : 5) * h;
        a.vx += dx * k; a.vy += dy * k; a.vz += dz * k;
        b.vx -= dx * k; b.vy -= dy * k; b.vz -= dz * k;
      }
      const damp = Math.exp(-3.4 * h);
      bodies.forEach((b, i) => {
        b.vx *= damp; b.vy *= damp; b.vz *= damp;
        if (i !== grab) {
          b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
        }
      });
    }
    // the pulled thing follows the finger, in the plane of the view
    if (step === 0 && grab >= 0 && last && !fresh && last.grab === grab) {
      const b = bodies[grab];
      const pf = project(b).pf;
      const x = (s.px - last.gx) / (S * zm * pf);
      const y = (s.py - last.gy) / (S * zm * pf);
      const y1 = y * cosP;
      const z1 = -y * sinP;
      const [wx, wy, wz] = [x * cosY - z1 * sinY, y1, x * sinY + z1 * cosY];
      b.x += wx; b.y += wy; b.z += wz;
      if (x || y) [b.vx, b.vy, b.vz] = [wx * 30, wy * 30, wz * 30];
    }
    seen = bodies.map(project);
    if (hub >= 0) posed = hubTargets(g, hub, seen, W, H, tall, S, zm, lay.grow);
    else if (film >= 0) posed = choreograph(g, seen, film, W, H, tall, fl);
    else posed = seen.map((v) => ({ x: v.x, y: v.y, o: 0, sc: 1, dim: 0, big: 0 }));
    bodies.forEach((b, i) => {
      const to = posed[i];
      const tx = to.x - seen[i].x;
      const ty = to.y - seen[i].y;
      if (fresh) Object.assign(b, { ox: tx, oy: ty, o: to.o, big: to.big, sc: to.sc, dim: to.dim });
      else {
        b.ovx += ((tx - b.ox) * 130 - b.ovx * 17) * h; b.ox += b.ovx * h;
        b.ovy += ((ty - b.oy) * 130 - b.ovy * 17) * h; b.oy += b.ovy * h;
        // opens with a fat overshoot, snaps shut like a poked anemone
        const opening = to.o > b.o;
        b.ov += ((to.o - b.o) * (opening ? 150 : 320) - b.ov * (opening ? 14.5 : 28)) * h; b.o += b.ov * h;
        b.bigv += ((to.big - b.big) * (to.big ? 220 : 40) - b.bigv * (to.big ? 30 : 13)) * h; b.big = clamp(b.big + b.bigv * h, 0, 1);
        b.sc += (to.sc - b.sc) * (1 - Math.exp(-9 * h));
        b.dim += (to.dim - b.dim) * (1 - Math.exp(-8 * h));
      }
      b.sx = seen[i].x + b.ox;
      b.sy = seen[i].y + b.oy;
      // (the finger holds it where it is, whatever else wants it)
      if (i === grab) [b.sx, b.sy] = [seen[i].x + b.ox, seen[i].y + b.oy];
    });
  }

  const R = g.nodes.map((node, i) => {
    const intro = s.dt > 0 || !fresh ? smooth(clamp(0.6 + time * 1.5 - seeds[i] * 0.3, 0, 1)) : 1;
    return node.r * S * zm * seen[i].pf * bodies[i].sc * (1 + 0.045 * Math.sin(time * 2.1 + seeds[i] * 30) * sway) * (i === grab ? 1.12 : 1) * lay.grow * intro;
  });
  const colors = g.nodes.map((node) => hex(node.color));
  const cream = hex(CREAM);
  const ink = hex(INK);

  /* cords: a sprung middle, a shiver when plucked */
  const mineTo = new Set(film >= 0 ? g.relations[film].map((r) => r.to) : []);
  const moved = !fresh && last ? Math.hypot(s.px - last.px, s.py - last.py) : 0;
  // (a finger that has just landed has not crossed anything)
  const plucks = moved >= 1.5 && s.pointing && (s.press < 0.5 || last!.held) && film < 0 && hub < 0;
  const cords: Cord[] = [];
  const cordOf = new Map<string, Cord>();
  const rates = (up: boolean) => 1 - Math.exp(-(up ? 9 : 16) * dt);
  g.edges.forEach((e, i) => {
    const r = ropes[i];
    const a = bodies[e.a];
    const b = bodies[e.b];
    const mine = film >= 0 && ((e.a === film && mineTo.has(e.b)) || (e.b === film && mineTo.has(e.a)));
    const show = hub >= 0 ? (e.a === hub || e.b === hub ? 1 : 0) : e.extra ? (mine ? 1 : 0) : 1;
    const dimTo = mine || (hub >= 0 && show) ? 0 : Math.max(a.dim, b.dim) + (film >= 0 ? 0.12 : 0);
    const len = Math.hypot(b.sx - a.sx, b.sy - a.sy);
    const tx = (a.sx + b.sx) / 2;
    const ty = (a.sy + b.sy) / 2 + len * (mine ? 0.07 : 0.17);
    if (fresh) Object.assign(r, { mx: tx, my: ty, show, fade: dimTo });
    else {
      r.show += (show - r.show) * rates(show > r.show);
      r.fade += (dimTo - r.fade) * (1 - Math.exp(-8 * dt));
      for (let k = 0; k < steps; k++) {
        r.vx += ((tx - r.mx) * 90 - r.vx * 7) * h; r.vy += ((ty - r.my) * 90 - r.vy * 7) * h;
        r.mx += r.vx * h; r.my += r.vy * h;
      }
      r.amp *= Math.exp(-2.6 * dt);
      r.phase += dt * 34;
      const squeeze = 0.25 + 1.5 * Math.pow(0.5 + 0.5 * Math.sin(time * 3.2 + i * 1.3), 2);
      r.bead = (r.bead + dt * 0.11 * squeeze * (i % 3 ? 1 : -1) * (sway > 0 ? 1 : 0) + 1) % 1;
    }
    if (r.show < 0.02 || cords.length >= MAX_CORDS) return;
    if (plucks && r.show >= 0.5 && r.amp <= 5) {
      const A: [number, number] = [a.sx, a.sy];
      const M: [number, number] = [r.mx, r.my];
      const B: [number, number] = [b.sx, b.sy];
      let from = A;
      for (let k = 1; k <= 12; k++) {
        const at = bez(A, M, B, k / 12);
        if (crosses(last!.px, last!.py, s.px, s.py, from[0], from[1], at[0], at[1])) {
          r.amp = Math.min(26, 8 + moved * 0.5);
          r.vx += (s.px - last!.px) * 9; r.vy += (s.py - last!.py) * 9;
          break;
        }
        from = at;
      }
    }
    const beaded = !e.extra && !(e.kind === 2 && i % 2);
    const cord: Cord = {
      a: [a.sx, a.sy],
      b: [b.sx, b.sy],
      m: [r.mx, r.my],
      w: S * zm * (e.kind === 0 ? 0.17 : e.kind === 1 ? 0.11 : 0.065) * (mine ? 1.35 : 1) * r.show * (r.fade > 0.2 ? 0.8 : 1) * lerp(seen[e.a].pf, seen[e.b].pf, 0.5),
      fade: clamp(r.fade, 0, 1),
      za: zOf(seen[e.a].z) + 0.002,
      zb: zOf(seen[e.b].z) + 0.002,
      swing: Math.sin(r.phase) * r.amp + Math.sin(time * 2.4 + i) * 2.5 * sway,
      bead: beaded ? r.bead : -9,
      ca: g.nodes[e.a].film >= 0 ? colors[e.a] : cream,
      cb: e.kind === 0 ? cream : e.kind === 1 ? ink : colors[e.b],
    };
    cords.push(cord);
    cordOf.set(`${e.a} ${e.b}`, cord);
  });

  /* beads and knots */
  const balls: Ball[] = [];
  g.edges.forEach((e, i) => {
    const cord = cordOf.get(`${e.a} ${e.b}`);
    if (!cord || cord.bead < 0 || ropes[i].show < 0.5 || balls.length >= MAX_BALLS - 48) return;
    const [x, y] = bez(cord.a, cord.m, cord.b, cord.bead);
    const rr = S * zm * (e.kind === 2 ? 0.16 : 0.24) * Math.sin(Math.PI * clamp(cord.bead, 0.04, 0.96)) ** 0.35;
    const other = g.nodes[e.b].film >= 0 ? e.b : e.a;
    const whose = i % 2 ? other : e.a;
    balls.push({ x, y, z: lerp(cord.za, cord.zb, cord.bead) - 0.005, r: rr, color: colors[whose], film: whose, fade: cord.fade });
  });
  for (let i = n; i < count && balls.length < MAX_BALLS - 2; i++) {
    const node = g.nodes[i];
    const b = bodies[i];
    const z = zOf(seen[i].z);
    const fade = i === hub ? 0 : clamp(b.dim, 0, 1);
    balls.push({ x: b.sx, y: b.sy, z: z - 0.008, r: R[i] * (node.main ? 1 : 1.05), color: colors[i], film: -1, fade });
    if (node.main) balls.push({ x: b.sx, y: b.sy, z: z - 0.01, r: R[i] * 0.45, color: ink, film: -1, fade });
  }

  /* buds and their framed pictures */
  const buds: Bud[] = [];
  const screens: Screen[] = [];
  const dive = smooth(open);
  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    const big = smooth(b.big);
    const seed = seeds[i];
    const Rr = Math.max(1, R[i]);
    const own = flowerOf(W, H, tall, s.aspects[i] ?? 1.6);
    const pet = new Float32Array(PETALS * 4);
    const wid = new Float32Array(PETALS);
    ringLayout(pet, wid, Rr * 2.1, Rr * 2.1, Rr * 1.15, seed * 0.5, false);
    if (big > 0.001) {
      const petB = new Float32Array(PETALS * 4);
      const widB = new Float32Array(PETALS);
      ringLayout(petB, widB, own.sw, own.sh, own.L, 0.12 + Math.sin(time * 0.6) * 0.035 * sway, true);
      for (let j = 0; j < pet.length; j++) pet[j] = lerp(pet[j], petB[j], big);
      for (let j = 0; j < PETALS; j++) wid[j] = lerp(wid[j], widB[j], big);
    }
    const dv = i === item ? dive : 0;
    let cx = b.sx;
    let cy = b.sy;
    if (dv > 0.001) {
      const petB = new Float32Array(PETALS * 4);
      const widB = new Float32Array(PETALS);
      frameLayout(petB, widB, W, H, tall, time * 1.1);
      for (let j = 0; j < pet.length; j++) pet[j] = lerp(pet[j], petB[j], dv);
      for (let j = 0; j < PETALS; j++) wid[j] = lerp(wid[j], widB[j], dv);
      cx = lerp(cx, W / 2, dv);
      cy = lerp(cy, H / 2, dv);
    }
    const bl = (time * 0.23 + seed * 7) % 1;
    const tx = s.pointing ? s.px : W / 2 + Math.sin(time * 0.8 + seed * 5) * W * 0.3;
    const ty = s.pointing ? s.py : H / 2 + Math.cos(time * 0.63 + seed * 3) * H * 0.3;
    const dl = Math.hypot(tx - b.sx, ty - b.sy) || 1;
    const reach = Math.min(1, dl / 200) / dl;
    const o = clamp(b.o, 0, 1.2);
    buds.push({ film: i, x: cx, y: cy, z: zOf(seen[i].z), R: Rr, o: b.o, big: b.big, dv, dim: b.dim, seed, spin: Math.sin(time * 0.3 + seed * 9) * 0.25 * sway, blink: bl < 0.045 && sway > 0 ? Math.sin((bl / 0.045) * Math.PI) : 0, look: [(tx - b.sx) * reach, (ty - b.sy) * reach], pet, wid });
    if (o < 0.12) continue;
    const grow = smooth(clamp((o - 0.12) / 0.5, 0, 1)) * 0.35 + clamp((o - 0.12) / 0.88, 0, 1.2) * 0.65;
    const small = Rr * 1.12;
    let hw = lerp(small, own.sw / 2, big) * grow;
    let hh = lerp(small, own.sh / 2, big) * grow;
    let rad = lerp(Math.min(hw, hh), Math.min(30, hh * 0.3), big);
    let rim = lerp(4, tall ? 8 : 12, big);
    let sx = b.sx;
    let sy = b.sy;
    if (dv > 0.001) {
      const q = insetOf(W, tall);
      sx = lerp(sx, (q.l + W - q.r) / 2, dv);
      sy = lerp(sy, (q.t + H - q.b) / 2, dv);
      hw = lerp(hw, (W - q.l - q.r) / 2, dv);
      hh = lerp(hh, (H - q.t - q.b) / 2, dv);
      rad = lerp(rad, 28, dv);
      rim = lerp(rim, 0.5, dv);
    }
    screens.push({ film: i, x: sx, y: sy, hw, hh, rim, rad, alpha: 1, big });
  }

  /* the ground: the new colour sweeps over from the thing that opens */
  const colour = film >= 0 ? g.nodes[film].color : hub >= 0 ? (g.nodes[hub].main ? HUB_ARTIST : HUB_ROLE) : s.ground;
  const from = fresh || !last ? { base: hex(colour), wave: hex(colour), x: W / 2, y: H / 2, t: 1, hex: colour } : { ...last.ground };
  if (colour !== from.hex) {
    const k = smooth(clamp(from.t * 1.6, 0, 1));
    from.base = from.base.map((v, i) => lerp(v, from.wave[i], k)) as Rgb;
    from.wave = hex(colour);
    from.hex = colour;
    from.x = focus >= 0 ? bodies[focus].sx : W / 2;
    from.y = focus >= 0 ? bodies[focus].sy : H / 2;
    from.t = 0;
  } else from.t = Math.min(1, from.t + dt / 0.85);
  const reach = Math.hypot(W, H) * 1.15;
  const ground = { base: from.base, wave: from.wave, x: from.x, y: from.y, radius: from.t >= 1 ? reach * 2 : (1 - (1 - from.t) ** 2.2) * reach };

  /* the big name, where the hand-written page has it */
  const named = focus >= 0 || s.nameAway ? 0 : 1;
  const nameAlpha = fresh ? named : last!.nameAlpha + (named - last!.nameAlpha) * (1 - Math.exp(-7 * dt));
  // (a touch smaller than the CSS size: the raster has no tighter letter spacing)
  const size = (tall ? Math.min(W * 0.28, H * 0.16) : Math.min(W * 0.19, H * 0.29)) * 0.94;
  // (written words come with this much room round them)
  const pad = size * 0.16;
  const places = tall
    ? [[14 - pad, 84 + size * 0.4, 'left'], [W - 14 + pad, H / 2, 'right'], [14 - pad, H - 104 - size * 0.4, 'left']]
    : [[W * 0.022 - pad, H * 0.08 + size * 0.4, 'left'], [W * 0.27 - pad, H * 0.36 + size * 0.4, 'left'], [W * 0.976 + pad, H * 0.945 - size * 0.4, 'right']];
  const title = nameAlpha > 0.01 && dive < 0.5 ? s.name.slice(0, 3).map((text, i) => ({ text, size, x: places[i][0] as number, y: places[i][1] as number, align: places[i][2] as 'left' | 'right', alpha: nameAlpha })) : [];

  /* words */
  const at: Posed[] = bodies.map((b) => ({ x: b.sx, y: b.sy, o: b.o, sc: b.sc, dim: b.dim, big: b.big }));
  let words: Word[] = [];
  const px = tall ? 15 : 17;
  const taken: { x: number; y: number; w: number; h: number }[] = [];
  const pill = (text: string, x: number, y: number, size: number, dark: boolean, alpha: number, force = false): boolean => {
    const tw = s.measure(text, size);
    if (tw === null || !text.trim()) return false;
    const w = tw + size * 1.1;
    const hh = size * 1.45;
    const bx = clamp(x - w / 2, 8, W - w - 8);
    if (!force && (y < 62 || y + hh > H - 6 || taken.some((o) => bx < o.x + o.w && bx + w > o.x && y < o.y + o.h && y + hh > o.y))) return false;
    taken.push({ x: bx, y, w, h: hh });
    const x0 = bx + hh / 2;
    const x1 = bx + w - hh / 2;
    words.push({ text, size, a: [x0, y + hh / 2], m: [(x0 + x1) / 2, y + hh / 2], b: [x1, y + hh / 2], t0: (bx + (w - tw) / 2 - x0) / Math.max(1, x1 - x0), t1: (bx + (w + tw) / 2 - x0) / Math.max(1, x1 - x0), dark, alpha });
    return true;
  };
  if (dive <= 0.05 && hub >= 0) {
    const b = bodies[hub];
    const label = g.nodes[hub].label;
    pill(label, b.sx, b.sy - (tall ? 18 : 34), tall ? (label.length > 16 ? 22 : 30) : 50, true, 1, true);
    for (const i of g.nodes[hub].members) {
      const m = bodies[i];
      const name = g.nodes[i].label;
      if (m.o > 0.4) pill(name.length > 24 ? `${name.slice(0, 22)}…` : name, m.sx, m.sy + R[i] * 1.22, tall ? 14 : 18, false, clamp((m.o - 0.4) * 3, 0, 1), true);
    }
  } else if (dive <= 0.05 && film >= 0) {
    if (bodies[film].o >= 0.6) words = wordsOf(s, at, R, cordOf, film, fl, 1);
  } else if (dive <= 0.05) {
    // every knot has its name while nothing is open
    for (const t of title) {
      const w = s.measure(t.text, t.size) ?? 0;
      taken.push({ x: t.align === 'left' ? t.x : t.x - w, y: t.y - t.size * 0.36, w, h: t.size * 0.72 });
    }
    const a = fresh ? 1 : smooth(clamp((time - 0.3) * 2, 0, 1));
    const knots = g.nodes.map((_, i) => i).slice(n).sort((p, q) => Number(g.nodes[q].main) - Number(g.nodes[p].main) || g.nodes[q].members.length - g.nodes[p].members.length);
    for (const i of knots) {
      const b = bodies[i];
      const node = g.nodes[i];
      if (b.dim > 0.2 || a <= 0) continue;
      const big = node.main ? px + 1 : px - 1;
      if (!pill(node.label, b.sx, b.sy + R[i] + 3, big, node.main, a)) pill(node.label, b.sx, b.sy - R[i] - px * 1.45, px - 1, node.main, a);
    }
  }

  /* what can be pointed at; later ones lie on top */
  const spots: Scene['spots'] = [];
  const box = (it: number, x: number, y: number, a: number, b: number) => spots.push({ item: it, quad: [(x - a) / W, (y - b) / H, (x + a) / W, (y - b) / H, (x + a) / W, (y + b) / H, (x - a) / W, (y + b) / H] });
  if (dive < 0.5) {
    for (const i of g.nodes.map((_, i) => i).sort((p, q) => seen[p].z - seen[q].z)) {
      if (i === film || (hub >= 0 && bodies[i].dim > 0.4)) continue;
      const r = Math.max(22, i < n ? R[i] * 1.15 : R[i] + 12);
      box(i, bodies[i].sx, bodies[i].sy, r, r);
    }
    // the open flower lies on top: three boxes make a round enough shape of it
    if (film >= 0) for (const [x, y] of [[0.8, 0.4], [0.64, 0.64], [0.4, 0.8]]) box(film, bodies[film].sx, bodies[film].sy, fl.a * x, fl.b * y);
  }

  const state: LiveState = { time, seconds: s.seconds ?? 0, tall, bodies, ropes, ground: from, nameAlpha, px: s.px, py: s.py, held: s.press > 0.5, grab, gx: s.px, gy: s.py };
  return { state, scene: { cords, balls, buds, screens, words, ground, spots, dive, title } };
}
