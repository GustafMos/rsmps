/**
 * Flower Net, the numbers: projects and the tags they share become buds and knots, a deterministic force layout places them,
 * and a focused bud arranges the others round its flower. Everything is a closed function of the inputs: no state, no clock.
 */

export interface Project {
  name: string;
  tags: string[];
  color: string;
  /** Projects with the same thread word are tied in pairs by a thin cord (a year, a series). */
  thread?: string;
  /** Size of the bud, 0 = from the number of tags. */
  size?: number;
}

export const PALETTE = ['#ffc21a', '#ff6ad5', '#5ab6ff', '#5cf07c', '#c89bff', '#1fd9c8', '#ff8a1c', '#aede3c', '#ff7d90', '#46aeff', '#ffe733', '#bb9bff', '#3ed1b4', '#ff9242', '#86d0e0', '#ffb98a'];
export const CREAM = '#fff3df';
export const INK = '#2b0a22';
export const DEMO_TEXT = [
  'Paper Lanterns | Juniper Choir, Video, 2025 | #aede3c',
  'Slow Tide | Film, Edit, 2024 | #5ab6ff',
  'Night Market | Juniper Choir, Stage, 2025 | #ff6ad5',
  'Salt and Wire | Film, Colour, 2023 | #ffc21a',
  'The Long Stair | Stage, Lights, 2024 | #c89bff',
  'Quiet Engines | Film, Edit, 2025 | #1fd9c8',
  'Amber Road | Video, Colour, 2023 | #ff8a1c',
  'Glass Orchard | Juniper Choir, Lights, 2024 | #5cf07c',
  'North Window | Video, Edit, 2025 | #ff7d90',
  'Low Sun | Stage, Colour, 2023 | #ffe733',
  'Tin Harbour | Film, Lights, 2024 | #46aeff',
  'Second Spring | Video, Stage, 2025 | #bb9bff',
].join('\n');

/** How many petals round a bud, and the most knots and cords drawn. */
export const PETALS = 12;
export const MAX_PROJECTS = 40;

export const hex = (h: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
  const n = parseInt(m ? m[1] : 'ff6ad5', 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

/** One project per line: Name | tag, tag | #colour | thread | size (all but the name optional). */
export function parseProjects(text: string): Project[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, MAX_PROJECTS)
    .map((line, i) => {
      const [name = '', tags = '', color = '', thread = '', size = ''] = line.split('|').map((s) => s.trim());
      return { ...(thread ? { thread } : {}), ...(Number(size) > 0 ? { size: clamp(Number(size), 0.4, 2) } : {}), name, tags: [...new Set(tags.split(',').map((s) => s.trim()).filter(Boolean))], color: /^#?[0-9a-f]{6}$/i.test(color) ? (color.startsWith('#') ? color : `#${color}`) : PALETTE[i % PALETTE.length] };
    });
}

/** How many pictures each of `items` projects owns: "3 2 4", one number for all, or shared out in order. Pure. */
export function countsOf(text: string, items: number, pictures: number): number[] {
  const given = text.split(/[\s,]+/).filter(Boolean).map((v) => Math.max(0, Math.round(Number(v)) || 0));
  if (given.length > 1) return Array.from({ length: items }, (_, i) => given[i] ?? 1);
  if (given.length === 1 && given[0] > 0) return Array.from({ length: items }, () => given[0]);
  const each = Math.floor(pictures / Math.max(1, items));
  const rest = pictures - each * items;
  return Array.from({ length: items }, (_, i) => Math.max(0, each + (i < rest ? 1 : 0)));
}

/** The projects to show: the written ones, else one per picture (tied in loose groups), else the made-up ones. */
export function projectsOf(text: string, pictures: number): Project[] {
  const written = parseProjects(text);
  if (written.length) return written;
  if (!pictures) return parseProjects(DEMO_TEXT);
  const n = Math.min(MAX_PROJECTS, pictures);
  // unnamed ties (a leading space keeps the knot without words)
  return Array.from({ length: n }, (_, i) => ({ name: '', tags: [` ${Math.floor(i / 4)}`, ` x${i % 3}`], color: PALETTE[i % PALETTE.length] }));
}

export interface NetNode {
  /** Project number, or -1 for a knot (a shared tag). */
  film: number;
  label: string;
  color: string;
  r: number;
  main: boolean;
  members: number[];
}
export interface Edge {
  a: number;
  b: number;
  /** 0 the first tag of a project (strong), 1 another tag, 2 a thread from project to project. */
  kind: 0 | 1 | 2;
  label: string;
  /** Shown only while its project is open. */
  extra: boolean;
}
export interface Net {
  nodes: NetNode[];
  edges: Edge[];
  films: number;
  /** Every relation of one project, for when it is open. */
  relations: { to: number; label: string }[][];
  /** Other projects, strongest first. */
  related: number[][];
}

export function netOf(projects: readonly Project[]): Net {
  const films = projects.length;
  const nodes: NetNode[] = projects.map((p, i) => ({ film: i, label: p.name, color: p.color, r: p.size ?? Math.min(1.3, 0.8 + 0.06 * p.tags.length + 0.05 * ((i * 7) % 4)), main: false, members: [] }));
  const hubs = new Map<string, { label: string; members: number[]; main: boolean }>();
  projects.forEach((p, i) =>
    p.tags.forEach((tag, k) => {
      let h = hubs.get(tag.toLowerCase());
      if (!h) hubs.set(tag.toLowerCase(), (h = { label: tag.trim() ? tag : '', members: [], main: false }));
      h.members.push(i);
      if (k === 0) h.main = true;
    }),
  );
  const knots: { at: number; label: string; members: number[]; main: boolean }[] = [];
  for (const h of hubs.values()) {
    if (h.members.length < 2 || knots.length >= 24) continue;
    const main = h.main && h.members.every((m) => projects[m].tags[0]?.toLowerCase() === h.label.toLowerCase());
    knots.push({ at: nodes.length, ...h, main });
    nodes.push({ film: -1, label: h.label, color: main ? CREAM : INK, r: main ? 0.46 : 0.3, main, members: h.members });
  }
  const edges: Edge[] = [];
  const relations: Net['relations'] = [];
  projects.forEach((_, i) => {
    const mine = knots.filter((k) => k.members.includes(i));
    const sorted = [...mine].sort((a, b) => Number(b.main) - Number(a.main) || a.members.length - b.members.length);
    sorted.forEach((k, n) => edges.push({ a: i, b: k.at, kind: k.main ? 0 : 1, label: k.label, extra: n >= 2 }));
    relations.push(mine.map((k) => ({ to: k.at, label: k.label })));
  });
  // threads: pairs along each word, and from an open project to the next of its own
  const threads = new Map<string, number[]>();
  projects.forEach((p, i) => {
    if (p.thread) threads.set(p.thread, [...(threads.get(p.thread) ?? []), i]);
  });
  const tied = (a: number, b: number) => edges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
  for (const [word, ids] of threads) {
    for (let k = 1; k < ids.length; k += 2) edges.push({ a: ids[k - 1], b: ids[k], kind: 2, label: word, extra: false });
    ids.forEach((i, k) => {
      if (ids.length < 2) return;
      const to = ids[(k + 1) % ids.length];
      relations[i].push({ to, label: word });
      if (!tied(i, to)) edges.push({ a: i, b: to, kind: 2, label: word, extra: true });
    });
  }
  const related = projects.map((_, i) =>
    projects
      .map((q, j) => ({ j, score: j === i ? 0 : knots.reduce((s, k) => (k.members.includes(i) && k.members.includes(j) ? s + 10 / k.members.length + 1 + (k.main ? 100 : 0) : s), q.thread && q.thread === projects[i].thread ? 1 : 0) }))
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score || a.j - b.j)
      .slice(0, 4)
      .map((s) => s.j),
  );
  return { nodes, edges, films, relations, related };
}

export interface Layout {
  pos: [number, number, number][];
  w: number;
  h: number;
  grow: number;
}

/** A deterministic 3D force layout, stretched into the shape of the screen. */
export function layoutOf(g: Net, tall: boolean): Layout {
  let seed = tall ? 11 : 29;
  const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const n = g.nodes.length;
  const q = g.nodes.map(() => [rand() * 8 - 4, rand() * 8 - 4, rand() * 8 - 4]);
  for (let it = 0; it < 420; it++) {
    const cool = 0.09 * (1 - it / 430);
    const f = q.map((p) => [-p[0] * 0.09, -p[1] * 0.09, -p[2] * 0.2]);
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const dx = q[i][0] - q[j][0];
        const dy = q[i][1] - q[j][1];
        const dz = q[i][2] - q[j][2];
        const k = (2.6 * (g.nodes[i].r + g.nodes[j].r)) / (dx * dx + dy * dy + dz * dz + 0.05);
        f[i][0] += dx * k; f[i][1] += dy * k; f[i][2] += dz * k;
        f[j][0] -= dx * k; f[j][1] -= dy * k; f[j][2] -= dz * k;
      }
    for (const e of g.edges) {
      const w = e.kind === 0 ? 0.16 : e.kind === 1 ? 0.035 : 0.012;
      for (let k = 0; k < 3; k++) {
        const d = (q[e.b][k] - q[e.a][k]) * w;
        f[e.a][k] += d;
        f[e.b][k] -= d;
      }
    }
    for (let i = 0; i < n; i++) {
      const len = Math.hypot(f[i][0], f[i][1], f[i][2]) || 1;
      const m = Math.min(len * 0.12, cool * 6) / len;
      for (let k = 0; k < 3; k++) q[i][k] += f[i][k] * m;
    }
  }
  const W = tall ? 11.4 : 22.5;
  const H = tall ? 22 : 12.6;
  const grow = tall ? 1.06 : 1;
  const size = [W, H, 6];
  const pos = q.map(() => [0, 0, 0] as [number, number, number]);
  for (let k = 0; k < 3; k++) {
    const lo = Math.min(...q.map((p) => p[k]));
    const hi = Math.max(...q.map((p) => p[k]));
    const order = q.map((_, i) => i).sort((a, b) => q[a][k] - q[b][k]);
    order.forEach((i, rank) => {
      pos[i][k] = ((0.5 * rank) / Math.max(1, n - 1) + (0.5 * (q[i][k] - lo)) / (hi - lo || 1) - 0.5) * size[k];
    });
  }
  for (let it = 0; it < 260; it++) {
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const dx = pos[i][0] - pos[j][0];
        const dy = pos[i][1] - pos[j][1];
        const d = Math.hypot(dx, dy) || 0.01;
        const min = (g.nodes[i].r + g.nodes[j].r) * grow + (g.nodes[i].film >= 0 && g.nodes[j].film >= 0 ? 0.6 : 0.8);
        if (d >= min) continue;
        const m = ((min - d) / d) * 0.25;
        pos[i][0] += dx * m; pos[i][1] += dy * m; pos[j][0] -= dx * m; pos[j][1] -= dy * m;
      }
    for (const p of pos) {
      p[0] = Math.max(-W / 2, Math.min(W / 2, p[0]));
      p[1] = Math.max(-H / 2, Math.min(H / 2, p[1]));
    }
  }
  return { pos, w: W + 2.4, h: H + 2.4, grow };
}

export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

/**
 * A spring's step response at share `t` of a transition, in closed form: 0 at 0, exactly 1 at 1, overshooting when the
 * damping `c` is small against the stiffness `k`.
 */
export function spring(t: number, k: number, c: number, seconds = 0.9): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const s = t * seconds;
  const a = c / 2;
  const d = k - a * a;
  const v = d > 1e-6 ? 1 - Math.exp(-a * s) * (Math.cos(Math.sqrt(d) * s) + (a / Math.sqrt(d)) * Math.sin(Math.sqrt(d) * s)) : 1 - Math.exp(-Math.sqrt(k) * s) * (1 + Math.sqrt(k) * s);
  return lerp(v, 1, smooth((t - 0.75) / 0.25));
}

export interface Flower {
  /** Framed picture, petal length, and the half axes of the whole flower, in page units. */
  sw: number;
  sh: number;
  L: number;
  a: number;
  b: number;
}

export function flowerOf(W: number, H: number, tall: boolean, aspect: number): Flower {
  const portrait = aspect < 1;
  let sw: number;
  let sh: number;
  let L: number;
  if (tall) {
    sw = Math.min(W * 0.72, 330);
    sh = Math.min(H * 0.34, sw * (portrait ? 1.25 : 1.02));
    L = Math.min(H * 0.11, 96);
  } else {
    sh = H * 0.4;
    sw = Math.min(W * 0.4, sh * (portrait ? 0.8 : 1.55));
    L = H * 0.175;
  }
  return { sw, sh, L, a: sw / 2 + L * 0.8, b: sh / 2 + L };
}

/** Where a node stands before anything opens: page units, depth, and its size factor. */
export interface Seen {
  x: number;
  y: number;
  z: number;
  pf: number;
}

export interface Posed {
  x: number;
  y: number;
  /** Open 0..1, size factor, dimmed 0..1, grown to the big flower 0..1. */
  o: number;
  sc: number;
  dim: number;
  big: number;
}

/** Every node while project `focus` is open: the flower in the middle, its relations round it, the others pushed out. */
export function choreograph(g: Net, seen: readonly Seen[], focus: number, W: number, H: number, tall: boolean, fl: Flower): Posed[] {
  const out: Posed[] = seen.map((n) => ({ x: n.x, y: n.y, o: 0, sc: 0.7, dim: 0.5, big: 0 }));
  const fn = seen[focus];
  const cx = tall ? W / 2 : clamp(fn.x, W * 0.41, W * 0.59);
  const fy = tall ? H * 0.435 : clamp(fn.y, fl.b + 6, H - fl.b - 14);
  Object.assign(out[focus], { x: cx, y: fy, o: 1, sc: 1, dim: 0, big: 1 });
  const ring: number[] = [];
  for (const r of g.relations[focus]) ring.push(r.to);
  for (const j of g.related[focus]) if (!ring.includes(j) && ring.length < 9) ring.push(j);
  for (const i of ring) {
    const film = g.nodes[i].film >= 0;
    out[i].dim = 0;
    out[i].sc = film ? 0.82 : 1.1;
    if (film) out[i].o = 0.13;
  }
  if (tall) {
    const sorted = [...ring].sort((a, b) => seen[a].y - seen[b].y);
    const half = Math.floor(sorted.length / 2);
    const top = sorted.slice(0, half).sort((a, b) => seen[a].x - seen[b].x);
    const bot = sorted.slice(half).sort((a, b) => seen[a].x - seen[b].x);
    for (const [row, ys] of [
      [top, [clamp(fy - fl.b - 48, 84, H), clamp(fy - fl.b - 12, 100, H)]],
      [bot, [fy + fl.b + 34, fy + fl.b + 92]],
    ] as const) {
      row.forEach((i, k) => {
        out[i].x = row.length === 1 ? W / 2 : 40 + ((W - 80) * k) / (row.length - 1);
        out[i].y = Math.min(ys[k % 2], H - 138);
      });
    }
  } else {
    const items = ring.map((i) => ({ i, a: Math.atan2((seen[i].y - fy) / fl.b, (seen[i].x - cx) / fl.a) })).sort((a, b) => a.a - b.a);
    const sep = Math.min(0.75, ((Math.PI * 2) / Math.max(1, items.length)) * 0.9);
    for (let it = 0; it < 14 && items.length > 1; it++)
      for (let k = 0; k < items.length; k++) {
        const a = items[k];
        const b = items[(k + 1) % items.length];
        let d = b.a - a.a;
        if (k === items.length - 1) d += Math.PI * 2;
        if (d < sep) {
          a.a -= (sep - d) / 2;
          b.a += (sep - d) / 2;
        }
      }
    items.forEach(({ i, a }, k) => {
      const far = g.nodes[i].film >= 0 ? 1 : 0;
      out[i].x = clamp(cx + Math.cos(a) * (fl.a + 180 + far * 40 + (k % 2) * 70), 70, W - 90);
      out[i].y = clamp(fy + Math.sin(a) * (fl.b + 80 + far * 16 + (k % 2) * 24), 80, H - 60);
    });
  }
  g.nodes.forEach((_, i) => {
    if (i === focus || ring.includes(i)) return;
    const dx = seen[i].x - cx;
    const dy = seen[i].y - fy;
    const e = Math.hypot(dx / (fl.a + 190), dy / (fl.b + 130)) || 0.01;
    if (e < 1) {
      out[i].x = clamp(cx + dx / e, 20, W - 20);
      out[i].y = clamp(fy + dy / e, 60, H - 30);
    }
  });
  return out;
}

/** From one focus to the next at share `t`: offsets and petals spring, the rest eases. */
export function between(a: readonly Posed[], b: readonly Posed[], t: number): Posed[] {
  if (t >= 1) return b as Posed[];
  const move = spring(t, 130, 17);
  const open = spring(t, 150, 14.5);
  const shut = spring(t, 320, 28);
  const grow = spring(t, 220, 30);
  const shrink = spring(t, 40, 13);
  const ease = smooth(t * 1.4);
  return a.map((p, i) => {
    const q = b[i];
    return {
      x: lerp(p.x, q.x, move),
      y: lerp(p.y, q.y, move),
      o: Math.max(0, lerp(p.o, q.o, q.o > p.o ? open : shut)),
      big: clamp(lerp(p.big, q.big, q.big > p.big ? grow : shrink), 0, 1),
      sc: lerp(p.sc, q.sc, ease),
      dim: lerp(p.dim, q.dim, ease),
    };
  });
}

/** Position to the pair of projects and how far between them: whole numbers are at rest. */
export function focusOf(position: number, films: number): { a: number; b: number; t: number } {
  const n = Math.max(1, films);
  const wrap = (v: number) => ((v % n) + n) % n;
  const p = Number.isFinite(position) ? position : 0;
  const k = Math.floor(p + 1e-6);
  const t = clamp((p - k - 0.06) / 0.88, 0, 1);
  return { a: wrap(k), b: wrap(k + 1), t };
}
