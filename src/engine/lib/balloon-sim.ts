/**
 * The hands of Inflated Text: balloons on springs that can be poked, grabbed and pulled apart, that melt into one blob and come apart
 * as the next word, and shed drops. Plain numbers, no graphics: the node gives it the letters where they rest, the word number and
 * the finger, and draws what it says. World units: the letters' plane is z = 0, x right, y up.
 */
import { TILE_RES, type Field } from './inflate';

export interface Home {
  x: number;
  y: number;
  size: number;
  rz: number;
  R: number;
  half: [number, number, number];
  field: Field;
}

export interface Pose {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

export interface Ball {
  x: number;
  y: number;
  z: number;
  r: number;
}

export interface Dent extends Ball {
  /** How deep, in world units (negative bulges). */
  depth: number;
}

export interface Finger {
  /** Where it is, world units. */
  x: number;
  y: number;
  down: boolean;
}

export interface Step {
  dt: number;
  /** The word number as wired (fractions while the page glides to the next). */
  index: number;
  /** How many words there are: the number goes round them. */
  count: number;
  finger: Finger;
  /** -1..1, up and right positive. */
  tiltX: number;
  tiltY: number;
  /** Half the width of the picture, world units, and whether it is upright. */
  halfW: number;
  portrait: boolean;
  /** 0..1 from outside: rising, the letters melt into a puddle along the bottom; falling, they spring back. */
  melt?: number;
  /** World height of the bottom edge of the picture (where the puddle's letters sink to). */
  bottom?: number;
  /** A live page greets the visitor. */
  greet: boolean;
}

interface Body extends Pose {
  vx: number;
  vy: number;
  vz: number;
  wx: number;
  wy: number;
  wz: number;
}

interface Drop extends Ball {
  on: boolean;
  vx: number;
  vy: number;
  vz: number;
  r0: number;
  age: number;
  b: number;
  ox: number;
  oy: number;
}

interface Spring {
  on: boolean;
  b: number;
  /** The place on the body, in its own axes. */
  l: [number, number, number];
  a: number;
  v: number;
  held: boolean;
  age: number;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const MOONS = [
  { a: 0, rx: 1.02, ry: 0.62, sp: 0.42, r: 0.085 },
  { a: 2.4, rx: 1.0, ry: 0.9, sp: -0.3, r: 0.055 },
  { a: 4.1, rx: 0.86, ry: 1.02, sp: 0.23, r: 0.038 },
];
/** Depth of the camera (as in the shader). */
const CAMERA = 9;

/** Body to world = Ry * Rx * Rz, as its three columns (the body's axes). */
export function axes(rx: number, ry: number, rz: number): [number, number, number][] {
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  return [
    [cy * cz + sy * sx * sz, cx * sz, -sy * cz + cy * sx * sz],
    [-cy * sz + sy * sx * cz, cx * cz, sy * sz + cy * sx * cz],
    [sy * cx, -sx, cy * cx],
  ];
}

export class BalloonSim {
  time = 0;
  /** Which word is standing there (before the change shows, the old one). */
  film: number;
  shown: number;
  private trans: { t: number; dir: number; swapped: boolean } | null = null;
  melt = 0;
  private vmelt = 0;
  wob = 0;
  private spin = 0;
  private vspin = 0;
  private spinTo = 0;
  private lastIndex: number;
  floor = 0;
  /** Where the floor is gliding to: under the word last dressed. */
  private floorAim = 0;
  /** The word the change now running started from. */
  from = 0;
  /** The puddle: how much of it there is (a spring, 0..1.08), and whether the letters are in it. */
  pool = 0;
  private vpool = 0;
  paged = false;
  private meltIn = 0;
  private bodies: Body[] = [];
  private homes: Home[] = [];
  private drops: Drop[] = [];
  private dents: Spring[] = [];
  private rolls = 0;
  private grab = { down: false, on: false, body: -1, dx: 0, dy: 0, sx: 0, sy: 0, lx: 0, ly: 0, t0: 0, vx: 0, vy: 0, moved: 0, dent: null as Spring | null, trail: 0 };
  /** The last lift of the finger: its speed throws drops along a change that follows. */
  private lifted = { at: -9, vx: 0, vy: 0 };
  private greeted = false;

  constructor(index: number, homes: Home[], floor: number) {
    this.film = this.shown = this.from = Math.round(index);
    this.lastIndex = index;
    this.floor = this.floorAim = floor;
    this.dress(homes, false);
  }

  /** How far the pictures and colours have gone over to the new word (1 when no change runs). */
  get mix(): number {
    if (!this.trans) return 1;
    const t = clamp((this.trans.t - 0.28) / 0.55, 0, 1);
    return t * t * (3 - 2 * t);
  }

  /** No change of words is running. */
  get settled(): boolean {
    return !this.trans;
  }

  /** Stand in (or out of) the puddle at once: a picture that does not move in time shows the Melt as it is. */
  rest(melt: number, bottom: number): void {
    this.meltIn = melt;
    this.paged = melt >= 0.5;
    this.pool = this.melt = this.paged ? 1 : 0;
    this.vpool = this.vmelt = 0;
    if (this.paged) this.bodies.forEach((b, i) => Object.assign(b, { x: (i - (this.bodies.length - 1) / 2) * 0.5, y: bottom - 0.25, z: 0 }));
  }

  /** New letters. After a change of words they start in a knot in the middle and spring apart. */
  dress(homes: Home[], burstApart: boolean): void {
    this.homes = homes;
    this.bodies = homes.map((h, i) => {
      const x = burstApart ? Math.cos(i * 2.1) * 0.2 : h.x;
      const y = burstApart ? Math.sin(i * 2.1) * 0.2 : h.y;
      const old = this.bodies[i];
      return {
        x,
        y,
        z: 0,
        vx: burstApart ? (h.x - x) * 2.5 : 0,
        vy: burstApart ? (h.y - y) * 2.5 : 0,
        vz: 0,
        rx: old?.rx ?? 0,
        ry: old?.ry ?? 0,
        rz: old?.rz ?? h.rz,
        wx: 0,
        wy: 0,
        wz: 0,
      };
    });
    if (burstApart) this.wob = 0.03;
    this.dents = [];
  }

  private rand(): number {
    const s = Math.sin(++this.rolls * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  }

  private nearest(x: number, y: number): number {
    let k = 0, best = 1e9;
    this.bodies.forEach((b, i) => {
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < best) [best, k] = [d, i];
    });
    return k;
  }

  burst(px: number, py: number, vx: number, vy: number, n: number): void {
    for (let k = 0; k < n; k++) {
      let d = this.drops.find((q) => !q.on);
      if (!d) {
        if (this.drops.length >= 13) return;
        d = { on: false, x: 0, y: 0, z: 0, r: 0, vx: 0, vy: 0, vz: 0, r0: 0, age: 0, b: 0, ox: 0, oy: 0 };
        this.drops.push(d);
      }
      const bi = this.nearest(px, py), b = this.bodies[bi];
      if (!b) return;
      Object.assign(d, { on: true, b: bi, ox: (px - b.x) * 0.7, oy: (py - b.y) * 0.7, age: 0, x: px, y: py, z: 0.1 });
      d.vx = vx * (0.35 + this.rand() * 0.6) + (this.rand() - 0.5) * 2.4;
      d.vy = vy * (0.35 + this.rand() * 0.6) + (this.rand() - 0.5) * 2.4;
      d.vz = (this.rand() - 0.3) * 1.4;
      const big = this.rand();
      d.r0 = d.r = 0.06 + big * this.rand() * 0.14;
    }
  }

  /** How near a point is to the balloons, and which one is nearest (the same shape the shader draws, without its seam). */
  private distance(x: number, y: number, z: number): { d: number; body: number } {
    let best = 9, body = -1;
    this.bodies.forEach((b, i) => {
      const h = this.homes[i];
      const [c0, c1, c2] = axes(b.rx, b.ry, b.rz);
      const ax = x - b.x, ay = y - b.y, az = z - b.z;
      const qx = c0[0] * ax + c0[1] * ay + c0[2] * az, qy = c1[0] * ax + c1[1] * ay + c1[2] * az, qz = c2[0] * ax + c2[1] * ay + c2[2] * az;
      let d = Math.hypot(Math.max(Math.abs(qx) - h.half[0], 0), Math.max(Math.abs(qy) - h.half[1], 0), Math.max(Math.abs(qz) - h.half[2], 0));
      if (d < 0.1) {
        const u = qx / h.size + 0.5, v = -qy / h.size + 0.5;
        const d2 = sample(h.field, u, v) * h.size;
        const wide = Math.max(-d2 - h.R, 0);
        d = Math.hypot(Math.max(d2 + h.R, 0), Math.max(Math.abs(qz) - 0.45 * (1 - Math.exp(-wide * 2.4)), 0) / 1.12) - h.R;
      }
      if (d < best) [best, body] = [d, i];
    });
    return { d: best, body };
  }

  /** The balloon under a point of the screen (given on the letters' plane), or null. */
  pick(x: number, y: number, slack = 0.07): { x: number; y: number; z: number; b: number } | null {
    const l = Math.hypot(x / CAMERA, y / CAMERA, 1);
    const dx = x / CAMERA / l, dy = y / CAMERA / l, dz = -1 / l;
    let t = 6.5;
    for (let i = 0; i < 90 && t < 12; i++) {
      const px = dx * t, py = dy * t, pz = CAMERA + dz * t;
      const at = this.distance(px, py, pz);
      if (at.d < slack) return { x: px, y: py, z: pz, b: at.body };
      t += Math.max(at.d * 0.7, 0.02);
    }
    return null;
  }

  private dentAt(h: { x: number; y: number; z: number; b: number }, held: boolean, strength: number): Spring {
    let d = this.dents.find((q) => !q.on);
    if (!d) {
      if (this.dents.length < 8) this.dents.push((d = { on: false, b: 0, l: [0, 0, 0], a: 0, v: 0, held: false, age: 0 }));
      else d = this.dents.reduce((a, b) => (a.age > b.age ? a : b));
    }
    const b = this.bodies[h.b];
    const [c0, c1, c2] = axes(b.rx, b.ry, b.rz);
    const x = h.x - b.x, y = h.y - b.y, z = h.z - b.z;
    Object.assign(d, { on: true, b: h.b, age: 0, held, a: 0, v: strength });
    d.l = [c0[0] * x + c0[1] * y + c0[2] * z, c1[0] * x + c1[1] * y + c1[2] * z, c2[0] * x + c2[1] * y + c2[2] * z];
    return d;
  }

  /** The finger: dents, pulls, pokes and flicks. */
  private hand(f: Finger, dt: number, s: Step): void {
    const g = this.grab;
    if (this.paged) {
      // over an open page the balloons are not there to be touched
      if (g.dent) g.dent.held = false;
      Object.assign(g, { down: f.down, on: false, dent: null, moved: 1, vx: 0, vy: 0 });
      return;
    }
    if (f.down && !g.down) {
      const h = this.trans ? null : this.pick(f.x, f.y, 0.1);
      Object.assign(g, { down: true, on: !!h, body: h ? h.b : -1, sx: f.x, sy: f.y, lx: f.x, ly: f.y, t0: this.time, vx: 0, vy: 0, dx: 0, dy: 0, moved: 0, dent: null, trail: 0 });
      if (h) {
        g.dent = this.dentAt(h, true, 1.4);
        this.wob = Math.max(this.wob, 0.014);
        const b = this.bodies[h.b];
        b.wx += (h.y - b.y) * -3;
        b.wy += (h.x - b.x) * 3;
        b.vz -= 0.8;
      }
    } else if (f.down) {
      const mx = f.x - g.lx, my = f.y - g.ly;
      if (mx || my) {
        g.vx = g.vx * 0.4 + (mx / Math.max(dt, 0.008)) * 0.6;
        g.vy = g.vy * 0.4 + (my / Math.max(dt, 0.008)) * 0.6;
        g.moved += Math.abs(mx) + Math.abs(my);
        g.lx = f.x;
        g.ly = f.y;
        g.dx = clamp(f.x - g.sx, -0.8, 0.8);
        g.dy = clamp(f.y - g.sy, -0.8, 0.8);
        const h = this.pick(f.x, f.y);
        g.trail++;
        if (h) {
          if (g.dent && g.trail > 3) {
            g.dent.held = false;
            g.dent = this.dentAt(h, true, 0.9);
            g.trail = 0;
          } else if (!g.dent) g.dent = this.dentAt(h, true, 1);
          if (Math.hypot(g.vx, g.vy) > 11 && this.rand() < 0.35) this.burst(h.x, h.y, g.vx * 0.6, g.vy * 0.6, 1);
        }
      }
    } else if (g.down) {
      g.down = false;
      if (g.dent) g.dent.held = false;
      g.on = false;
      g.dent = null;
      this.lifted = { at: this.time, vx: g.vx, vy: g.vy };
      const speed = Math.hypot(g.vx, g.vy);
      // about 55 screen pixels, as the page's own swipe: a swipe turns the word and throws no drops of its own
      const far = Math.abs(f.x - g.sx);
      const sideways = far > (s.portrait ? 0.4 : 0.26) && far > Math.abs(f.y - g.sy) * 1.2 && (this.time - g.t0 < 0.9 || far > s.halfW * 0.8);
      if (sideways) return;
      if (g.moved > 0.3 && speed > 5) {
        this.burst(f.x, f.y, clamp(g.vx, -6, 6) * 0.6, clamp(g.vy, -6, 6) * 0.6, 5);
        this.wob = 0.03;
      } else if (g.moved < 0.08) {
        const h = this.pick(f.x, f.y, 0.12);
        if (h) {
          const b = this.bodies[h.b];
          this.burst(h.x, h.y, (h.x - b.x) * 3, (h.y - b.y) * 3, 3);
          this.wob = Math.max(this.wob, 0.03);
          b.vz -= 1.2;
        } else {
          this.wob = Math.max(this.wob, 0.018);
          for (const b of this.bodies) {
            b.vx += (b.x - f.x) * 0.5;
            b.vy += (b.y - f.y) * 0.5;
          }
        }
      }
    }
  }

  /** Where the word number is heading: as soon as it leaves a whole number. */
  private heading(index: number): number {
    const last = this.lastIndex;
    this.lastIndex = index;
    if (index === this.film) return this.film;
    const up = index > last || (index === last && index > this.film);
    return up ? Math.ceil(index - 0.004) : Math.floor(index + 0.004);
  }

  private change(to: number): void {
    this.from = this.shown;
    const dir = Math.sign(to - this.film);
    this.film = to;
    this.trans = { t: 0, dir, swapped: false };
    this.spinTo += dir * Math.PI * 2;
    this.wob = Math.max(this.wob, 0.025);
    const thrown = this.time - this.lifted.at < 0.6 ? this.lifted : { vx: dir * 3, vy: 0 };
    if (!this.paged) this.burst(dir * -0.5, 0, clamp(thrown.vx || dir * 3, -7, 7), clamp(thrown.vy, -4, 4), 5);
  }

  /**
   * Advance. `homesOf` gives the letters of a word number (asked when the old letters have melted away).
   */
  step(s: Step, homesOf: (film: number) => { homes: Home[]; floor: number }): void {
    // no time, no step: the same moment asked twice changes nothing
    if (!(s.dt > 0)) return;
    const total = Math.min(s.dt, 0.05);
    const inMelt = s.melt ?? 0;
    const was = this.paged;
    if (inMelt <= 0.001 || inMelt < this.meltIn - 1e-4) this.paged = false;
    else if (inMelt >= 0.999 || inMelt > this.meltIn + 1e-4) this.paged = true;
    this.meltIn = inMelt;
    if (was && !this.paged) {
      // the page closes: they jump back up
      this.wob = 0.035;
      for (const b of this.bodies) b.vy += 3;
    }
    const n = Math.max(1, Math.ceil(total / (1 / 60) - 1e-6));
    const to = this.heading(unwound(s.index, this.film, s.count));
    if (to !== this.film) this.change(to);
    if (s.greet && !this.greeted && this.time + total > 0.45 && this.time < 1) {
      this.greeted = true;
      const b = this.bodies[0];
      if (b) {
        this.wob = 0.028;
        b.vz -= 1.2;
        b.vy += 0.9;
        this.burst(b.x - 0.2, b.y + 0.3, -2.5, 2.5, 3);
      }
    }
    for (let k = 0; k < n; k++) this.advance(total / n, s, homesOf);
  }

  private advance(dt: number, s: Step, homesOf: (film: number) => { homes: Home[]; floor: number }): void {
    this.time += dt;
    this.hand(s.finger, dt, s);
    const trans = this.trans;
    if (trans) {
      trans.t += dt;
      if (!trans.swapped && trans.t > 0.52) {
        trans.swapped = true;
        this.shown = this.film;
        const next = homesOf(this.film);
        this.floorAim = next.floor;
        this.dress(next.homes, true);
      }
      if (trans.t > 1.15) this.trans = null;
    }
    const melting = !!this.trans && !this.trans.swapped;
    const paged = this.paged;
    const aim = melting || paged ? 1 : 0;
    this.vmelt += ((aim - this.melt) * (aim ? 70 : 90) - this.vmelt * (aim ? 15 : 11.5)) * dt;
    this.melt = clamp(this.melt + this.vmelt * dt, -0.06, 1);
    this.vspin += ((this.spinTo - this.spin) * 22 - this.vspin * 7.2) * dt;
    this.spin += this.vspin * dt;
    this.wob *= Math.exp(-dt * 2.6);
    this.vpool += (((paged ? 1 : 0) - this.pool) * 46 - this.vpool * 11) * dt;
    this.pool = clamp(this.pool + this.vpool * dt, 0, 1.08);
    this.floor += (this.floorAim - this.floor) * Math.min(1, dt * 7);

    const count = this.bodies.length;
    const g = this.grab;
    const t = this.time;
    this.bodies.forEach((b, i) => {
      const h = this.homes[i];
      let tx = h.x + Math.sin(t * 0.53 + i * 1.9) * 0.025, ty = h.y + Math.sin(t * 0.9 + i * 2.3) * 0.045, tz = Math.sin(t * 0.4 + i) * 0.04;
      if (melting) {
        const a = this.spin * 0.5 + (i * 6.283) / count + t * 2;
        tx = Math.cos(a) * 0.24;
        ty = Math.sin(a * 1.3) * 0.18;
        tz = Math.sin(a) * 0.2;
      }
      if (paged) {
        tx = (i - (count - 1) / 2) * 0.5;
        ty = (s.bottom ?? -3) - 0.25;
        tz = 0;
      }
      const held = g.on && g.body === i;
      if (held) {
        tx += g.dx * 0.75;
        ty += g.dy * 0.75;
      }
      const k = paged ? 30 : held ? 140 : 62, c = paged ? 9 : 8.2;
      b.vx += ((tx - b.x) * k - b.vx * c) * dt;
      b.vy += ((ty - b.y) * k - b.vy * c) * dt;
      b.vz += ((tz - b.z) * k - b.vz * c) * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      const trx = s.tiltY * 0.2 + Math.sin(t * 0.37 + i) * 0.07 - b.vy * 0.07;
      const tryy = s.tiltX * 0.34 + Math.sin(t * 0.29 + i * 2.6) * 0.16 + b.vx * 0.09;
      const trz = h.rz + Math.sin(t * 0.45 + i * 3.1) * 0.03 - b.vx * 0.08;
      b.wx += ((trx - b.rx) * 40 - b.wx * 6) * dt;
      b.wy += ((tryy - b.ry) * 40 - b.wy * 6) * dt;
      b.wz += ((trz - b.rz) * 40 - b.wz * 6) * dt;
      b.rx += b.wx * dt;
      b.ry += b.wy * dt;
      b.rz += b.wz * dt;
    });
    for (const d of this.dents) {
      if (!d.on) continue;
      d.age += dt;
      d.v += (((d.held ? 0.17 : 0) - d.a) * 190 - d.v * 6.2) * dt;
      d.a += d.v * dt;
      if (!d.held && d.age > 0.3 && Math.abs(d.a) < 0.004 && Math.abs(d.v) < 0.05) d.on = false;
    }
    for (const d of this.drops) {
      if (!d.on) continue;
      d.age += dt;
      const b = this.bodies[d.b % count];
      if (!b) continue;
      const k = d.age < 0.25 ? 3 : 8 + d.age * 26;
      const dx = b.x + d.ox - d.x, dy = b.y + d.oy - d.y;
      d.vx += (dx * k - d.vx * 3.4) * dt;
      d.vy += (dy * k - d.vy * 3.4) * dt;
      d.vz += (-d.z * k - d.vz * 3.4) * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.r = d.r0;
      if ((d.age > 0.7 && Math.hypot(dx, dy) < 0.3) || d.age > 2.4) {
        d.r0 -= dt * 0.22;
        if (d.r0 < 0.02) d.on = false;
      }
    }
  }

  /** Where every letter stands now, with the turn of a change of words. */
  poses(): Pose[] {
    const turn = this.spin - this.spinTo;
    return this.bodies.map((b) => ({ x: b.x, y: b.y, z: b.z, rx: b.rx, ry: b.ry + turn, rz: b.rz }));
  }

  /** The drops in the air, and the three little ones that never quite leave. */
  balls(portrait: boolean): Ball[] {
    const out: Ball[] = this.drops.filter((d) => d.on).map((d) => ({ x: d.x, y: d.y, z: d.z, r: d.r }));
    if (!this.paged && this.pool < 0.05) MOONS.forEach((o, k) => {
      const a = o.a + this.time * o.sp;
      const ax = portrait ? 1.22 : 2.55 * o.rx, ay = portrait ? 2.15 * o.ry : 1.02 * o.ry;
      out.push({ x: Math.cos(a) * ax, y: Math.sin(a) * ay, z: Math.sin(a * 2 + k) * 0.4, r: o.r * (portrait ? 0.9 : 1) });
    });
    return out;
  }

  pushed(): Dent[] {
    return this.dents.flatMap((d) => {
      const b = d.on ? this.bodies[d.b] : undefined;
      if (!b) return [];
      const [c0, c1, c2] = axes(b.rx, b.ry, b.rz);
      return [{
        x: b.x + c0[0] * d.l[0] + c1[0] * d.l[1] + c2[0] * d.l[2],
        y: b.y + c0[1] * d.l[0] + c1[1] * d.l[1] + c2[1] * d.l[2],
        z: b.z + c0[2] * d.l[0] + c1[2] * d.l[1] + c2[2] * d.l[2],
        r: 0,
        depth: d.a,
      }];
    });
  }
}

/** The same word number, on the round nearest to the word standing there: going past the last one does not run back through all. */
export function unwound(index: number, film: number, count: number): number {
  return index + count * Math.round((film - index) / count);
}

/** Bilinear reading of a letter's distance field at (u, v), 0..1 from its top left. */
function sample(f: Field, u: number, v: number): number {
  const x = clamp(u * TILE_RES - 0.5, 0, TILE_RES - 1.001), y = clamp(v * TILE_RES - 0.5, 0, TILE_RES - 1.001);
  const i = x | 0, j = y | 0, fx = x - i, fy = y - j, a = f.sdf, k = j * TILE_RES + i;
  return (a[k] * (1 - fx) + a[k + 1] * fx) * (1 - fy) + (a[k + TILE_RES] * (1 - fx) + a[k + TILE_RES + 1] * fx) * fy;
}
