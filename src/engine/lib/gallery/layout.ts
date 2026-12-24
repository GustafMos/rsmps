/**
 * Disc Gallery, where every panel stands: a river, a wall or a ring of many pictures. Position, speed and open alone decide the
 * picture. Pure: no GPU, no clock.
 */
export type GalleryLayout = 'river' | 'wall' | 'ring';

export const mod = (a: number, n: number): number => ((a % n) + n) % n;
export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
export const smooth = (x: number): number => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** How far item i stands from the middle: it wraps without a seam. */
export const offset = (i: number, position: number, n: number): number => mod(i - position + n / 2, n) - n / 2;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The largest box of this shape inside an area, centred. */
export function fit(area: Box, aspect: number): Box {
  let w = area.w;
  let h = w / aspect;
  if (h > area.h) {
    h = area.h;
    w = h * aspect;
  }
  return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h };
}

/** A tall picture (a phone). */
export const isTall = (W: number, H: number): boolean => W < H * 0.85;

/** Canvas pixels for one pixel of the screen the sizes were made for: 1440 wide, or 390 wide on a phone. */
export const unitOf = (W: number, H: number): number => W / (isTall(W, H) ? 390 : 1440);

export interface Panel {
  /** Which picture it belongs to (0 = the first). */
  item: number;
  /** Centre and size in canvas pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Turn about the upright axis, radians. */
  ry: number;
  /** Quarter turns of its disc cloud: a whole number shows one picture, between them it melts into the next. */
  turn: number;
  /** Which pictures of its own it shows at whole turns k and k + 1. */
  frames: [number, number];
  /** The picture on its back, shown when it faces away. */
  back: number | null;
  mess: number;
  /** Pixels the discs stream by. */
  stream: [number, number];
  alpha: number;
  pale: number;
  /** How fine its discs are (1 = the usual). */
  density: number;
  lift: number;
  order: number;
  /** 0..1 the discs fly to `target` and become the large picture. */
  g: number;
  /** A soft oval on the floor: middle, half sizes, strength. */
  shadow: [number, number, number, number, number] | null;
  /** Fill the box and crop (tiles), rather than the picture's own shape. */
  cover: boolean;
}

export interface GalleryInput {
  layout: GalleryLayout;
  W: number;
  H: number;
  /** Shape (width over height) of every picture. */
  aspects: number[];
  /** How many stills each picture has for turning and for its back (not counting itself). */
  stills: number[];
  position: number;
  speed: number;
  pointerX: number;
  pointerY: number;
  /** The picture under the mouse or -1, and how far it has come up, 0..1. */
  hover: number;
  lift: number;
  /** A cut through the hovered picture's stills: which of its own frames. */
  trail: number;
  open: number;
  openItem: number;
  /** Where the large picture stands, in pixels. */
  area: Box;
  /** The first picture stands larger (a portrait of its own). */
  firstBig?: boolean;
  wallPlan?: string;
}

export interface GalleryScene {
  panels: Panel[];
  /** The large sharp picture: which item, its box, how solid. */
  hero: (Box & { item: number; alpha: number }) | null;
  /** The room the large picture has. */
  area: Box;
  /** Where the discs of a gathering wall are going. */
  gather: Box | null;
}

/** The order of the panel that stands for the open picture once it has arrived: over everything. */
export const STAGE = 2000;

/** The open picture as a panel of its own, `turn` of the way into its next still. Pure. */
export const stagePanel = (item: number, box: Box, turn: number): Panel => ({ ...base(item), x: box.x + box.w / 2, y: box.y + box.h / 2, w: box.w, h: box.h, turn, order: STAGE });

const base = (item: number): Panel => ({ item, x: 0, y: 0, w: 1, h: 1, ry: 0, turn: 0, frames: [0, 0], back: null, mess: 0, stream: [0, 0], alpha: 1, pale: 0, density: 1, lift: 0, order: 0, g: 0, shadow: null, cover: false });

const KEYS = {
  desk: { x: [0, 0.39, 0.4, 0.43], y: [0, 0.27, 0.49, 0.8], w: [0.54, 0.23, 0.19, 0.16], h: [0.64, 0.3, 0.24, 0.2], mid: 0.5 },
  phone: { x: [0, 0.36, 0.38, 0.42], y: [0, 0.26, 0.5, 0.78], w: [0.88, 0.52, 0.44, 0.38], h: [0.52, 0.22, 0.18, 0.15], mid: 0.47 },
};

/** Where picture i stands in the river, d places below the middle (negative: above). */
export function riverSlot(W: number, H: number, aspect: number, i: number, d: number, firstBig = false): Box {
  const tall = isTall(W, H);
  const K = tall ? KEYS.phone : KEYS.desk;
  const u = Math.min(Math.abs(d), 2.999);
  const a = Math.floor(u);
  const f = u - a;
  const at = (k: number[]) => lerp(k[a], k[a + 1], f);
  const hh = firstBig && i === 0 && a === 0 ? lerp(tall ? 0.52 : 0.56, K.h[1], f) : at(K.h);
  const w = Math.min(at(K.w) * W, hh * H * aspect);
  const h = w / aspect;
  const cx = W * (0.5 + (i % 2 ? 1 : -1) * at(K.x));
  const cy = H * (K.mid + Math.sign(d) * at(K.y));
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

const FRONT = 1.02; // radians between the front picture and its neighbours

/** Where picture i stands on the ring, d places from the front. */
export function ringPlace(W: number, H: number, aspect: number, i: number, d: number, n: number, tilt: number, firstBig = false): Box & { phi: number; far: number; floor: number; rise: number } {
  const tall = isTall(W, H);
  const u = Math.abs(d);
  const phi = Math.sign(d) * (u <= 1 ? u * FRONT : FRONT + ((u - 1) * (Math.PI - FRONT)) / Math.max(0.5, n / 2 - 1));
  const far = (1 - Math.cos(phi)) / 2;
  const h0 = tall ? (W * 0.7) / 1.6 : Math.min(H * 0.42, (W * 0.44) / 1.7);
  let h = h0;
  let w = h * aspect;
  if (firstBig && i === 0) {
    h = tall ? Math.min(H * 0.4, (W * 0.74) / aspect) : Math.min(H * 0.5, (W * 0.489) / aspect);
    w = h * aspect;
  } else if (w > h0 * 1.8) {
    w = h0 * 1.8;
    h = w / aspect;
  }
  const k = 1 - 0.62 * Math.pow(far, 0.75);
  const rise = H * (tall ? 0.06 + 0.14 * tilt : 0.05 + 0.17 * tilt);
  const floor = H * (tall ? (i === 0 ? 0.66 : 0.64) : 0.76) - far * rise;
  const x = W / 2 + Math.sin(phi) * W * (tall ? 0.58 : 0.4);
  return { x: x - (w * k) / 2, y: floor - h * k, w: w * k, h: h * k, phi, far, floor, rise };
}

export interface Tile {
  col: number;
  row: number;
  w: number;
  h: number;
}

/**
 * The tiles of the wall. `plan`: first line "columns rows", then "column row width height" per picture (from 0). Without one a
 * mosaic is made: a few pictures are twice as large, the rest fill the gaps, and the last row is stretched.
 */
export function wallPlan(n: number, tall: boolean, plan = ''): { cols: number; rows: number; tiles: Tile[] } {
  const lines = plan.split('\n').map((l) => l.trim().split(/[\s,]+/).map(Number)).filter((l) => l.every(Number.isFinite) && (l.length === 2 || l.length === 4));
  if (lines.length > n && lines[0].length === 2 && lines.slice(1, n + 1).every((l) => l.length === 4)) {
    const [cols, rows] = lines[0];
    return { cols, rows, tiles: lines.slice(1, n + 1).map(([col, row, w, h]) => ({ col, row, w, h })) };
  }
  // as many large tiles as fill the rectangle, spread evenly through the list
  const tallness = tall ? 2.6 : 0.65;
  const width = Math.max(1, Math.min(tall ? 3 : 7, Math.round(Math.sqrt((n * 1.35) / tallness))));
  const cells = width * Math.ceil((n * 1.2) / width);
  const larger = width > 1 ? Math.min(Math.floor(n / 3), Math.floor((cells - n) / 3)) : 0;
  const every = larger ? n / larger : 0;
  const big = (i: number) => larger > 0 && Math.floor((i + every - 1) / every) !== Math.floor((i + every - 2) / every);
  const cols = width;
  const used = new Set<string>();
  const free = (c: number, r: number) => c < cols && !used.has(`${c},${r}`);
  const tiles: Tile[] = [];
  for (let i = 0; i < n; i++) {
    let s = big(i) && cols > 1 ? 2 : 1;
    let at: [number, number] | null = null;
    for (let r = 0; !at; r++) {
      for (let c = 0; c < cols && !at; c++) {
        if (!free(c, r)) continue;
        if (s === 2 && !(free(c + 1, r) && free(c, r + 1) && free(c + 1, r + 1))) continue;
        at = [c, r];
      }
      if (!at && r > n * 4) s = 1;
    }
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) used.add(`${at[0] + x},${at[1] + y}`);
    tiles.push({ col: at[0], row: at[1], w: s, h: s });
  }
  const rows = Math.max(...tiles.map((t) => t.row + t.h));
  // no holes: a tile grows into the empty cells to its right
  for (const t of tiles) {
    const room = () => Array.from({ length: t.h }, (_, y) => free(t.col + t.w, t.row + y)).every(Boolean);
    while (room()) {
      for (let y = 0; y < t.h; y++) used.add(`${t.col + t.w},${t.row + y}`);
      t.w++;
    }
  }
  return { cols, rows, tiles };
}

/** A picture's own frames for turning: itself, then its stills. With none, it turns into the next picture (`lent`). */
export const frameCount = (stills: number): number => 1 + Math.max(1, stills);

export function galleryScene(s: GalleryInput): GalleryScene {
  const n = s.aspects.length;
  if (!n) return { panels: [], hero: null, gather: null, area: s.area };
  const { W, H, position } = s;
  const tall = isTall(W, H);
  const px = unitOf(W, H);
  const open = clamp(s.open, 0, 1);
  const item = mod(Math.round(s.openItem), n);
  const speed = Math.abs(s.speed);
  const dir = Math.sign(s.speed);
  const target = fit(s.area, s.aspects[item]);
  const panels: Panel[] = [];

  if (s.layout === 'wall') {
    const plan = wallPlan(n, tall, s.wallPlan);
    const cw = W / plan.cols;
    const ch = H / plan.rows;
    const hov = s.hover >= 0 && s.hover < n && !open ? s.hover : -1;
    const lift = hov >= 0 ? s.lift : 0;
    const boxes = plan.tiles.map((t) => ({ x: t.col * cw, y: t.row * ch, w: t.w * cw, h: t.h * ch }));
    for (let i = 0; i < n && open < 1; i++) {
      const b = boxes[i];
      const p = { ...base(i), cover: true };
      const diag = ((b.x + b.w / 2) / W + (b.y + b.h / 2) / H) / 2;
      // one after another, from the top left corner
      const u = position - s.speed * diag * 0.34;
      const fast = smooth((speed - 2.2) / 5);
      const whole = Math.round(u);
      p.turn = speed < 0.02 && Math.abs(u - whole) < 0.004 ? whole : u;
      const count = frameCount(s.stills[i] ?? 0);
      const k0 = Math.floor(p.turn + 1e-4);
      const cut = i === hov ? s.trail : 0;
      p.frames = [mod(k0 + cut, count), mod(k0 + 1 + cut, count)];
      const len = fast * Math.min(b.w, b.h) * 0.7 * dir;
      p.stream = [len * 0.83, len * 0.55];
      p.density = 1 - fast * 0.2;
      let x = b.x + b.w / 2;
      let y = b.y + b.h / 2;
      let { w, h } = b;
      let mess = fast * 0.9;
      if (hov >= 0 && hov !== i) {
        const c = boxes[hov];
        const dx = x - (c.x + c.w / 2);
        const dy = y - (c.y + c.h / 2);
        const d = Math.hypot(dx, dy) || 1;
        const near = lift * Math.exp(-((d / (c.w * 1.15)) ** 2));
        x += (dx / d) * near * 26 * px;
        y += (dy / d) * near * 26 * px;
        p.ry = clamp(dx / c.w, -1, 1) * near * 0.34;
        if (near > 0.06) mess = Math.max(mess, near * 0.36);
      }
      if (i === hov && lift > 0) {
        const grow = 1 + 0.42 * lift;
        w *= grow;
        h *= grow;
        x = clamp(x, (w / 2) * lift, W - (w / 2) * lift) * lift + x * (1 - lift);
        y = clamp(y, (h / 2) * lift, H - (h / 2) * lift) * lift + y * (1 - lift);
        p.lift = lift;
        p.order = lift * 10;
      }
      Object.assign(p, { x, y, w, h, mess, g: open });
      panels.push(p);
    }
    // the grown tile lies over its neighbours
    panels.sort((a, b) => a.order - b.order);
    return { panels, hero: open > 0.9 ? { ...target, item, alpha: smooth((open - 0.9) / 0.1) } : null, gather: open > 0 ? target : null, area: s.area };
  }

  const tilt = clamp((1 - s.pointerY) / 2, 0, 1);
  for (let i = 0; i < n; i++) {
    const p = base(i);
    const d = offset(i, position, n);
    const isOpen = i === item && open > 0;
    const gone = isOpen ? 0 : open;
    const hovered = i === s.hover && !open && speed < 0.3 ? s.lift : 0;
    if (hovered > 0 && s.trail) p.frames = [mod(s.trail, frameCount(s.stills[i] ?? 0)), mod(s.trail, frameCount(s.stills[i] ?? 0))];
    if (s.layout === 'river') {
      if (!isOpen && (Math.abs(d) > 2.9 || gone >= 1)) continue;
      const b = riverSlot(W, H, s.aspects[i], i, d, s.firstBig);
      const big = b.w / (W * (tall ? 0.88 : 0.54));
      const fast = smooth((speed - 1.2 - big * 2.3) / 5);
      const flow = smooth((speed - 1.5) / 9);
      let x = b.x + b.w / 2;
      let y = b.y + b.h / 2;
      let mess = fast * 0.95;
      p.stream = [0, -dir * flow * H * 0.34];
      p.density = 1 - flow * 0.25;
      if (hovered) {
        const mx = ((s.pointerX + 1) / 2) * W;
        p.ry = hovered * clamp(((mx - x) / b.w) * 2, -1, 1) * 0.24;
        mess = Math.max(mess, hovered * 0.14);
      }
      if (gone) {
        const side = i % 2 ? 1 : -1;
        x += side * gone * gone * W * 0.3;
        y += d * gone * 60 * px;
        mess = Math.max(mess, smooth(gone * 2.4));
        p.stream = [side * Math.sin(gone * Math.PI) * 90 * px, p.stream[1]];
      }
      const k = 1 + 0.025 * hovered;
      Object.assign(p, { x, y, w: b.w * k, h: b.h * k, mess, lift: hovered, order: 10 - Math.abs(d) + hovered, alpha: 1 - smooth((gone - 0.3) / 0.7) });
    } else {
      if (!isOpen && gone >= 1) continue;
      const b = ringPlace(W, H, s.aspects[i], i, d, n, tilt, s.firstBig);
      const fast = smooth((speed - 1.1 - (1 - b.far) * 2.4) / 5);
      const flow = smooth((speed - 1.6) / 9);
      let x = b.x + b.w / 2;
      let y = b.y + b.h / 2;
      let mess = fast * 0.92;
      p.stream = [-dir * Math.cos(b.phi) * flow * W * 0.2, -dir * Math.sin(b.phi) * flow * b.rise * 0.6];
      if (gone) {
        x += (x - W / 2) * gone * 0.8;
        y += (y - H * 0.5) * gone * 0.3;
        mess = Math.max(mess, smooth(gone * 2.4));
      }
      const k = 1 + 0.025 * hovered;
      const alpha = 1 - smooth((gone - 0.15) / 0.6);
      Object.assign(p, {
        x, y: y - hovered * 6 * px, w: b.w * k, h: b.h * k, ry: b.phi, mess, order: 10 - b.far * 9, pale: b.far * 0.5, alpha,
        density: 1 - flow * 0.25 - b.far * 0.2, lift: hovered * 0.6, back: (s.stills[i] ?? 0) > 0 ? 1 : 0,
        shadow: [x, b.floor + 6 * px, b.w * (0.16 + 0.4 * Math.abs(Math.cos(b.phi))), Math.max(5 * px, b.h * 0.07), (0.46 - b.far * 0.28) * (1 - flow * 0.5) * alpha * (isOpen ? 1 - open : 1)],
      });
    }
    if (isOpen) {
      // it leaves its place for the large one, and stays a picture on the way
      const e = smooth(open);
      p.x = lerp(p.x, target.x + target.w / 2, e);
      p.y = lerp(p.y, target.y + target.h / 2, e);
      p.w = lerp(p.w, target.w, e);
      p.h = lerp(p.h, target.h, e);
      p.ry *= 1 - e;
      if (Math.cos(p.ry) < 0) p.ry = 0;
      p.mess *= 1 - e;
      p.stream = [p.stream[0] * (1 - e), p.stream[1] * (1 - e)];
      p.pale *= 1 - e;
      p.lift *= 1 - e;
      p.density = lerp(p.density, 1, e);
      p.alpha = 1;
      p.order = 1000;
      if (p.shadow && p.shadow[4] <= 0) p.shadow = null;
    }
    panels.push(p);
  }
  panels.sort((a, b) => a.order - b.order);
  return { panels, hero: null, gather: null, area: s.area };
}

/** The camera distance of the gallery, in pixels of the screen it was made for. */
export const CAMERA = 1800;

/** The four corners of a panel on the canvas, turned about its upright axis: top left, top right, bottom right, bottom left. */
export function corners(p: Pick<Panel, 'x' | 'y' | 'w' | 'h' | 'ry'>, unit: number): number[] {
  const cr = Math.cos(p.ry);
  const sr = Math.sin(p.ry);
  const out: number[] = [];
  for (const [cx, cy] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
    const lx = cx * p.w;
    const z = -lx * sr;
    const f = (CAMERA * unit) / Math.max(500 * unit, CAMERA * unit - z);
    out.push(p.x + lx * cr * f, p.y + cy * p.h * f);
  }
  return out;
}

/** The counts of stills per picture from words like "3 4 2", or from an even share. */
export function stillCounts(pictures: number, stills: number, counts: string, per: number): number[] {
  const own = counts.split(/[\s,;]+/).filter(Boolean).map(Number).filter(Number.isFinite);
  if (own.length) return Array.from({ length: pictures }, (_, i) => Math.max(0, Math.floor(own[i] ?? 0)));
  const share = per > 0 ? Math.floor(per) : Math.floor(stills / Math.max(1, pictures));
  return Array.from({ length: pictures }, () => Math.max(0, Math.min(share, stills)));
}

/** Where each picture's stills start in the one list. */
export function stillStart(counts: number[], i: number): number {
  let at = 0;
  for (let k = 0; k < i; k++) at += counts[k];
  return at;
}

/** While the mouse rests on a picture it cuts through its stills like a short trailer, then stays. `t` seconds since it came. */
export const trailFrame = (frames: number, t: number): number => mod(t <= 0 ? 0 : 1 + Math.floor(Math.min(t, 1.2) * 6), Math.max(1, frames));
