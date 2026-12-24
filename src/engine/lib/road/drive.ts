/**
 * How the car on the Endless Road behaves while a visitor drives it: springs sideways, leans, squats, jumps off ramps, floats,
 * knocks things flying and leaves puffs and tyre marks behind, and the camera follows a little late. Pure: a step takes the state
 * of the last frame and gives a new one. The road itself is not here: where the car is along it comes in as `s`, in metres.
 */

export type V3 = [number, number, number];

/** What the visitor does. */
export interface Hands {
  /** -1..1 where the visitor has steered to, and -1..1 a direct push to a side. */
  lane: number;
  steer: number;
  gas: number;
  brake: number;
  /** Counts up with each tap. */
  taps: number;
}

/** Something on the road that flies when the car drives into it. */
export interface Toy {
  key: number;
  s: number;
  x: number;
  kind: string;
  /** How far to a side it is still hit, metres. */
  reach?: number;
}

export interface Flyer {
  key: number;
  kind: string;
  s: number;
  x: number;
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

export interface Ground {
  /** Metres along the road and the length of the loop. */
  s: number;
  length: number;
  /** Speed to start with, m/s. */
  speed: number;
  /** 0..1 pulled over, and where the car stands then. */
  park: number;
  parkX: number;
  curveX: number;
  /** Low gravity, and high above the clouds. */
  low: boolean;
  fly: boolean;
  toys: Toy[];
  ramps: { s: number; x: number }[];
}

export interface Puff {
  s: number;
  x: number;
  y: number;
  life: number;
}

export interface Mark {
  s: number;
  x: number;
  a: number;
}

export interface CameraState {
  eye: V3;
  look: V3;
  fov: number;
  roll: number;
  /** The spring of pulling over, which overshoots a touch. */
  k: number;
  kv: number;
}

export interface Picture {
  cur: number;
  next: number;
  /** 0..1 of the wipe to `next`, and seconds since the last change. */
  fade: number;
  timer: number;
}

export interface DriveState {
  /** Own clock that never wraps, and the time of the last step. */
  time: number;
  seconds: number;
  s: number;
  v: number;
  x: number;
  xv: number;
  y: number;
  vy: number;
  yaw: number;
  roll: number;
  rv: number;
  pitch: number;
  pv: number;
  bob: number;
  bv: number;
  spin: number;
  shake: number;
  /** 0..1 brake lamps. */
  lamp: number;
  sway: number;
  /** Metres the car stands from where Position says, and Open the last time. */
  aside: number;
  asideFrom: number;
  open: number;
  park: number;
  parkFrom: number;
  gas: number;
  taps: number;
  /** Seconds since the last puff, puffs and marks left, and where the last mark was laid. */
  puffAt: number;
  puffs: Puff[];
  marks: Mark[];
  markAt: number;
  gone: { key: number; s: number }[];
  flyers: Flyer[];
  camera: CameraState | null;
  screens: Record<string, Picture>;
  /** Metres driven since the visitor first drove (or nine seconds passed); -1 before that. */
  away: number;
}

export const LANE_HOME = 2.4;
export const LANE_HALF = 8.6;
/** Lane -1 goes from home to the far left edge. */
export const LANE_REACH = 11;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const toward = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const wrap = (d: number, length: number) => d - Math.round(d / length) * length;
/** A made-up number 0..1 that stays the same for the same thing. */
const rand = (a: number, b: number) => {
  const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** Time since the last step: one frame's time when the clock went back, never more than a tenth of a second. */
export const stepTime = (last: { seconds: number } | null, seconds: number): number => (last && seconds > last.seconds ? Math.min(0.1, seconds - last.seconds) : 1 / 60);

export const wanted = (hands: Hands, sway: number, time: number): number => clamp(LANE_HOME + hands.lane * LANE_REACH + hands.steer * 6 + Math.sin(time * 0.33) * 1.1 * sway, -LANE_HALF, LANE_HALF);

function fresh(hands: Hands, road: Ground, seconds: number): DriveState {
  return { time: 0, seconds, s: road.s, v: road.speed, x: wanted(hands, 1, 0), xv: 0, y: 0, vy: 0, yaw: 0, roll: 0, rv: 0, pitch: 0, pv: 0, bob: 0, bv: 0, spin: 0, shake: 0, lamp: 0, sway: 1, aside: 0, asideFrom: 0, open: 0, park: road.park, parkFrom: LANE_HOME, gas: 0, taps: hands.taps, puffAt: 0, puffs: [], marks: [], markAt: road.s, gone: [], flyers: [], camera: null, screens: {}, away: -1 };
}

function launch(toy: Toy, speed: number, carX: number): Flyer {
  const r = (n: number) => rand(toy.key, n);
  return {
    key: toy.key, kind: toy.kind, s: toy.s, x: toy.x, y: 0.5,
    vs: speed * (1.1 + r(1) * 0.3) + 8, vx: (toy.x - carX) * 5 + (r(2) - 0.5) * 8, vy: 9 + r(3) * 6 + speed * 0.1,
    rx: 0, rz: 0, wx: -6 - r(4) * 8, wz: (r(5) - 0.5) * 12, life: 2.4,
  };
}

/** One step of the car. `last` null starts it at rest where the road is; the new state never shares anything that changes. */
export function stepDrive(last: DriveState | null, hands: Hands, road: Ground, seconds: number): DriveState {
  const dt = stepTime(last, seconds);
  const from = last ?? fresh(hands, road, seconds);
  const o: DriveState = { ...from, seconds, time: from.time + dt, puffs: from.puffs.map((p) => ({ ...p })), flyers: from.flyers.map((f) => ({ ...f })), marks: from.marks.slice(), gone: from.gone.slice() };
  const L = road.length;

  /* speed from the way the road went by; a far jump is not a speed */
  let ds = wrap(road.s - from.s, L);
  const jumped = Math.abs(ds) > 60;
  if (jumped) {
    ds = from.v * dt;
    o.gone = [];
    o.flyers = [];
    o.marks = [];
    o.puffs = [];
    o.camera = null;
    o.markAt = road.s;
  }
  o.s = road.s;
  const v0 = from.v;
  o.v = v0 + (ds / dt - v0) * toward(14, dt);
  const speed = Math.abs(o.v);
  const acc = (o.v - v0) / dt;
  // (a swipe is no gas and no tap: the car speeding up of its own tells of it)
  const drove = hands.gas > 0.5 || hands.brake > 0.5 || hands.taps > from.taps || Math.abs(hands.lane) > 0.05 || o.time > 9 || (o.time > 0.6 && !jumped && acc > 4);
  o.away = from.away >= 0 ? from.away + (jumped ? 0 : Math.max(0, ds)) : drove ? 0 : -1;

  /* sideways: a spring to the wanted place; pulling over takes the car to the billboard, and leaving lets it drive on from there */
  const idle = hands.gas < 0.5 && hands.brake < 0.5 && Math.abs(hands.lane) < 0.05 && Math.abs(hands.steer) < 0.05;
  o.sway = from.sway + ((idle ? 1 : 0) - from.sway) * toward(idle ? 0.7 : 4, dt);
  // (a page's spring may tremble at the end: nearly all the way counts as pulled over)
  const parking = road.park > 0 && (road.park >= from.park - 1e-4 || road.park > 0.98);
  o.park = road.park;
  if (parking) {
    if (from.park <= 0) o.parkFrom = from.x;
    o.x = o.parkFrom + (road.parkX - o.parkFrom) * road.park;
    o.xv = last ? (o.x - from.x) / dt : 0;
  } else {
    const want = wanted(hands, o.sway, o.time);
    for (let left = dt; left > 1e-6; left -= 1 / 60) {
      const h = Math.min(left, 1 / 60);
      o.xv += ((want - o.x) * 34 - o.xv * 8.4) * h;
      o.x += o.xv * h;
    }
  }

  /* up and down: floating, falling, landing and ramps */
  if (road.fly && !parking) {
    o.vy += ((6.5 + Math.sin(o.time * 1.3) - o.y) * 4 - o.vy * 2.4) * dt;
    o.y += o.vy * dt;
  } else if (o.y > 0 || o.vy > 0) {
    o.vy -= (road.low ? 7.5 : 14) * dt;
    o.y += o.vy * dt;
    if (o.y <= 0) {
      o.y = 0;
      o.bv -= Math.min(3, -o.vy * 0.22);
      o.shake = Math.min(1, -o.vy * 0.07);
      o.vy = o.vy < -5 ? -o.vy * 0.22 : 0;
    }
  }
  for (const r of road.ramps) {
    if (o.y < 0.05 && o.v > 0 && Math.abs(wrap(r.s - road.s, L)) < speed * dt + 0.8 && Math.abs(r.x - o.x) < 2) {
      o.vy = 3 + speed * 0.14;
      o.y = 0.06;
      o.pv += 1.2;
    }
  }

  /* what is knocked flying: hit, then thrown, bouncing until it is gone */
  o.gone = o.gone.filter((g) => Math.abs(wrap(g.s - road.s, L)) < Math.min(450, L * 0.45));
  if (road.park <= 0 && o.y <= 2) {
    for (const t of road.toys) {
      const d = wrap(t.s - road.s, L);
      if (d > 1.2 || d < -2.4 - speed * dt || Math.abs(t.x - o.x) >= (t.reach ?? 1.25) || o.gone.some((g) => g.key === t.key)) continue;
      o.gone.push({ key: t.key, s: t.s });
      o.flyers.push(launch(t, speed, o.x));
      o.shake = 0.7;
      o.pv -= 0.8;
    }
  }
  o.flyers = o.flyers.slice(-12);
  for (const f of o.flyers) {
    f.life -= dt;
    f.vy -= 26 * dt;
    f.y += f.vy * dt;
    f.s += f.vs * dt;
    f.x += f.vx * dt;
    f.rx += f.wx * dt;
    f.rz += f.wz * dt;
    if (f.y < 0.2 && f.vy < 0) {
      f.y = 0.2;
      f.vy *= -0.45;
      f.vs *= 0.7;
      f.wx *= 0.6;
      f.wz *= 0.6;
    }
  }
  o.flyers = o.flyers.filter((f) => f.life > 0);

  /* the body on its springs: a press or tap makes it squat, bumps heave it, speeding up and braking tip it */
  if (hands.gas > 0.5 && from.gas <= 0.5) {
    o.bv -= 0.5;
    o.pv += 0.5;
  }
  o.gas = hands.gas;
  if (hands.taps > from.taps) {
    o.bv -= 1.3;
    o.pv += 1.3;
  }
  o.taps = hands.taps;
  for (let left = dt; left > 1e-6; left -= 1 / 60) {
    const h = Math.min(left, 1 / 60);
    o.bv += (-o.bob * 120 - o.bv * 9 + (o.y < 0.1 ? (Math.sin(road.s * 1.7) + Math.sin(road.s * 0.53)) * o.v * 0.012 : 0)) * h;
    o.bob = clamp(o.bob + o.bv * h, -0.16, 0.16);
    o.rv += ((clamp(o.xv * 0.012 + road.curveX * o.v * 6, -0.1, 0.1) - o.roll) * 90 - o.rv * 9) * h;
    o.roll += o.rv * h;
    o.pv += ((clamp(acc * 0.0032, -0.07, 0.06) - o.pitch) * 90 - o.pv * 8) * h;
    o.pitch += o.pv * h;
  }
  o.yaw = from.yaw + (clamp(-o.xv * 0.028, -0.3, 0.3) - from.yaw) * toward(9, dt);
  o.spin = (from.spin - (o.v * dt) / 0.315) % (Math.PI * 2);
  o.shake = o.shake * Math.exp(-dt * 5);
  const lit = hands.brake > 0.5 || road.park >= 0.45 || acc < -12 ? 1 : 0;
  o.lamp = from.lamp + (lit - from.lamp) * toward(14, dt);

  /* exhaust puffs stay on the road, more of them on the gas */
  const gas = hands.gas > 0.5;
  o.puffAt = from.puffAt + dt;
  for (const p of o.puffs) {
    p.life = Math.max(0, p.life - dt * 1.9);
    p.y += dt * 0.5;
    p.s += dt * o.v * 0.72;
  }
  o.puffs = o.puffs.filter((p) => p.life > 0);
  if (o.puffAt > (gas ? 0.045 : 0.4) && o.y < 0.5) {
    o.puffAt = 0;
    o.puffs = [...o.puffs.slice(-23), { s: road.s - 2.2, x: o.x - 0.52 + o.yaw * 2, y: 0.34, life: 1 }];
  }

  /* tyre marks on a hard swerve or hard braking */
  if ((Math.abs(o.xv) > 6.5 || (hands.brake > 0.5 && o.v > 14)) && road.park <= 0 && o.y < 0.3 && wrap(road.s - o.markAt, L) > 0.9) {
    o.markAt = road.s;
    o.marks = [...o.marks, ...[-0.72, 0.72].map((w) => ({ s: road.s - 1.2, x: o.x + w, a: o.yaw }))].slice(-120);
  }
  if (wrap(road.s - o.markAt, L) < 0) o.markAt = road.s;
  return o;
}

/**
 * The camera follows its target a little late: place and aim at 14 (9 when pulling over), the view angle at 6, the lean from the
 * car's sideways speed at 4. `k` is the spring of pulling over, which overshoots a little.
 */
export function stepPull(last: CameraState | null, park: number, dt: number): { k: number; kv: number } {
  if (!last) return { k: park, kv: 0 };
  let { k, kv } = last;
  for (let left = dt; left > 1e-6; left -= 1 / 60) {
    const h = Math.min(left, 1 / 60);
    kv += ((park - k) * 16 - kv * 6.6) * h;
    k += kv * h;
  }
  return { k, kv };
}

export function followCamera(last: CameraState | null, to: { eye: V3; look: V3; fov: number; roll: number }, pull: { k: number; kv: number }, parking: boolean, dt: number): CameraState {
  if (!last) return { eye: [...to.eye], look: [...to.look], fov: to.fov, roll: to.roll, ...pull };
  const f = toward(parking ? 9 : 14, dt);
  const near = (a: V3, b: V3): V3 => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  return { eye: near(last.eye, to.eye), look: near(last.look, to.look), fov: last.fov + (to.fov - last.fov) * toward(6, dt), roll: last.roll + (to.roll - last.roll) * toward(4, dt), ...pull };
}

/**
 * Which picture a billboard shows: an opened one goes to `want`, a big one nearer than 90 m moves on every 2.2 s, and every
 * change wipes over 0.38 s.
 */
export function stepPicture(last: Picture | undefined, count: number, want: number | null, cycle: boolean, start: number, dt: number): Picture {
  const n = Math.max(1, count);
  const o: Picture = last ? { ...last } : { cur: (want ?? start) % n, next: (want ?? start) % n, fade: 0, timer: 0 };
  if (o.cur !== o.next) {
    o.fade += dt * 2.6;
    if (o.fade >= 1) [o.cur, o.fade] = [o.next, 0];
    return o;
  }
  if (want !== null) o.next = want % n;
  else if (cycle && n > 1 && (o.timer += dt) > 2.2) {
    o.timer = 0;
    o.next = (o.cur + 1) % n;
  }
  return o;
}
