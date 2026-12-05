import { hash01 } from './tree-gen';
import {
  add3, clamp01, cross3, mul3, norm3, remember, seeded, shiftColor, sameColor, sub3, MeshBuilder,
  type BuiltMesh, type Rgb, type V3,
} from './grass-gen';

/**
 * Procedural flowers (the Flowers node): a small clump of stems, leaves and simple flower heads, standing on y = 0, centred on the origin,
 * in metres. Two meshes: `plant` (stems, leaves and flower centres, colours in the vertices) and `petals` (the petals; a picture wired into
 * Petal color is drawn on them as their Material). Pure functions of FlowerShape + FlowerLook: same numbers = same clump, no Math.random.
 * Every vertex stores how far up its stem it is (frac) and a sway phase, for the wind (swayPositions in grass-gen.ts).
 */

export type FlowerKind = 'daisy' | 'tulip' | 'poppy' | 'lavender' | 'mix';
export const FLOWER_KINDS: readonly FlowerKind[] = ['daisy', 'tulip', 'poppy', 'lavender', 'mix'];
export type FlowerDetail = 'low' | 'normal' | 'high';
type HeadKind = Exclude<FlowerKind, 'mix'>;

export const flowerKindOf = (v: unknown): FlowerKind => (FLOWER_KINDS.includes(v as FlowerKind) ? (v as FlowerKind) : 'daisy');

interface HeadDef {
  height: number;
  /** Petals in a ring (0 for lavender). */
  petals: number;
  /** Petal length in metres. */
  size: number;
  centre: number;
  /** Petal outline: [outward, up, half width] as fractions of the size. */
  profile: readonly (readonly [number, number, number])[];
  /** Tilt of the head towards the way the stem leans. */
  tilt: number;
  petal: readonly number[];
  centreColor: readonly number[];
  leaves: number;
  leafLen: number;
  leafUp: number;
}

export const DEFAULT_PETAL_COLOR: readonly number[] = [0.96, 0.96, 0.92, 1];
export const DEFAULT_CENTRE_COLOR: readonly number[] = [0.96, 0.76, 0.1, 1];
export const DEFAULT_LEAF_COLOR: readonly number[] = [0.2, 0.46, 0.16, 1];

export const HEADS: Record<HeadKind, HeadDef> = {
  daisy: {
    height: 0.3, petals: 13, size: 0.045, centre: 0.016, tilt: 0.8,
    profile: [[0.12, 0, 0.07], [0.6, 0.04, 0.13], [1, -0.04, 0]],
    petal: DEFAULT_PETAL_COLOR, centreColor: DEFAULT_CENTRE_COLOR, leaves: 2, leafLen: 0.34, leafUp: 0.5,
  },
  tulip: {
    height: 0.38, petals: 6, size: 0.055, centre: 0, tilt: 0.1,
    profile: [[0.18, 0, 0.17], [0.55, 0.5, 0.3], [0.5, 1.0, 0.23], [0.15, 1.35, 0]],
    petal: [0.88, 0.12, 0.2, 1], centreColor: [0.2, 0.15, 0.1, 1], leaves: 2, leafLen: 0.62, leafUp: 1.1,
  },
  poppy: {
    height: 0.5, petals: 4, size: 0.06, centre: 0.014, tilt: 0.7,
    profile: [[0.1, 0, 0.3], [0.6, 0.2, 0.78], [1, 0.35, 0.72], [1.05, 0.3, 0]],
    petal: [0.92, 0.2, 0.1, 1], centreColor: [0.14, 0.1, 0.1, 1], leaves: 2, leafLen: 0.3, leafUp: 0.3,
  },
  lavender: {
    height: 0.45, petals: 0, size: 0.013, centre: 0, tilt: 0.05,
    profile: [[0, 0, 0.5], [0.8, 0.4, 0.55], [1, 1, 0]],
    petal: [0.55, 0.4, 0.82, 1], centreColor: [0.3, 0.2, 0.5, 1], leaves: 3, leafLen: 0.3, leafUp: 0.7,
  },
};

const MIX_PALETTE: readonly (readonly number[])[] = [
  [0.96, 0.96, 0.92, 1], [0.98, 0.82, 0.15, 1], [0.95, 0.45, 0.6, 1], [0.62, 0.38, 0.82, 1], [0.97, 0.5, 0.1, 1], [0.9, 0.15, 0.15, 1], [0.35, 0.5, 0.92, 1],
];
const MIX_KINDS: readonly HeadKind[] = ['daisy', 'poppy', 'tulip', 'lavender', 'daisy'];

export interface FlowerShape {
  kind: FlowerKind;
  seed: number;
  /** Metres; 0 = the kind's own. */
  height: number;
  /** Stems in the clump. */
  count: number;
  /** Multiplier of the petal size. */
  petalSize: number;
  /** Petals per head; 0 = the kind's own. */
  petalCount: number;
  detail: FlowerDetail;
}

export interface FlowerLook {
  petal: readonly number[];
  centre: readonly number[];
  leaf: readonly number[];
  /** A picture is drawn on the petals: only brightness is jittered. */
  picture: boolean;
  /** 0..1 */
  variety: number;
  variant: number;
}

export const effectiveHeight = (s: Pick<FlowerShape, 'kind' | 'height'>): number => (s.height > 0 ? s.height : HEADS[s.kind === 'mix' ? 'daisy' : s.kind].height * (s.kind === 'mix' ? 1.2 : 1));

/** The petal and centre colour to use: the user's own if they changed it, otherwise the kind's own. Mix has a colour per flower (null here). */
export function flowerColors(kind: FlowerKind, petal: readonly number[], centre: readonly number[]): { petal: readonly number[] | null; centre: readonly number[] } {
  const petalSet = !sameColor(petal, DEFAULT_PETAL_COLOR);
  const centreSet = !sameColor(centre, DEFAULT_CENTRE_COLOR);
  if (kind === 'mix') return { petal: petalSet ? petal : null, centre: centreSet ? centre : DEFAULT_CENTRE_COLOR };
  const k = HEADS[kind];
  return { petal: petalSet ? petal : k.petal, centre: centreSet ? centre : k.centreColor };
}

export function flowerKey(s: FlowerShape, l: FlowerLook): string {
  return [s.kind, s.seed, s.height, s.count, s.petalSize, s.petalCount, s.detail, l.petal.join(','), l.centre.join(','), l.leaf.join(','), l.picture ? 1 : 0, l.variety, l.variant].join('|');
}

export interface FlowerMeshes {
  plant: BuiltMesh;
  petals: BuiltMesh;
  height: number;
}

const STEM_SEGS: Record<FlowerDetail, number> = { low: 2, normal: 3, high: 4 };
const MAX_STEMS = 24;

export function buildFlowers(s: FlowerShape, look: FlowerLook): FlowerMeshes {
  const rnd = seeded(s.seed * 6151 + 29);
  const H0 = effectiveHeight(s);
  const plant = new MeshBuilder();
  const petals = new MeshBuilder();
  const n = Math.max(1, Math.min(MAX_STEMS, Math.round(s.count)));
  const R = Math.max(0.06, Math.sqrt(n) * 0.055);
  const segs = STEM_SEGS[s.detail];
  const up: V3 = [0, 1, 0];
  const jitterLight = (rgb: readonly number[], j: number): Rgb => shiftColor(rgb, (j - 0.5) * 0.03 * look.variety, 1, 1 + (j - 0.5) * 0.4 * look.variety);
  const petalTint = (rgb: readonly number[], j: number, t: number): Rgb => {
    if (look.picture) {
      const k = clamp01(0.92 + (j - 0.5) * 0.3 * look.variety);
      return [k, k, k];
    }
    // a little darker toward the middle of the flower
    return shiftColor(rgb, (j - 0.5) * 0.03 * look.variety, 1, (1 + (j - 0.5) * 0.4 * look.variety) * (0.86 + 0.14 * t));
  };
  const stemColor: Rgb = shiftColor(look.leaf, 0.0, 0.9, 0.9);

  for (let k = 0; k < n; k++) {
    const kind: HeadKind = s.kind === 'mix' ? MIX_KINDS[Math.floor(rnd() * MIX_KINDS.length)] : s.kind;
    const def = HEADS[kind];
    const kindScale = s.kind === 'mix' ? def.height / HEADS.daisy.height : 1;
    const H = H0 * (s.kind === 'mix' ? kindScale : 1) * (0.8 + 0.4 * rnd());
    const a0 = rnd() * Math.PI * 2;
    const r0 = k === 0 ? R * 0.15 * rnd() : R * Math.sqrt((k + rnd() * 0.5) / n);
    const a = k * 2.399963 + a0 * 0.3;
    const root: V3 = [Math.cos(a) * r0, 0, Math.sin(a) * r0];
    const lean = 0.08 + 0.22 * rnd() + r0 / R * 0.12;
    const lean0 = a + (rnd() - 0.5) * 0.8; // lean mostly outward
    const dir: V3 = [Math.cos(lean0), 0, Math.sin(lean0)];
    const phase = root[0] * 9 + root[2] * 7 + rnd() * 1.5;
    const j = rnd();
    const pos = (t: number): V3 => [root[0] + dir[0] * H * lean * t * t, H * (t - 0.1 * t * t), root[2] + dir[2] * H * lean * t * t];
    const tan = (t: number): V3 => norm3([dir[0] * H * lean * 2 * t, H * (1 - 0.2 * t), dir[2] * H * lean * 2 * t]);

    // stem: a thin three-sided tube
    const sr = 0.0035 * (0.7 + 0.3 * Math.min(2, H / 0.35));
    const rings: number[][] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const c = pos(t);
      const tg = tan(t);
      const s1 = norm3(cross3(tg, [0.3, 0.1, 1]));
      const s2 = norm3(cross3(tg, s1));
      const rad = sr * (1 - 0.35 * t);
      const col = jitterLight(stemColor, j);
      const ring: number[] = [];
      for (let q = 0; q < 3; q++) {
        const ang = (q / 3) * Math.PI * 2;
        const d = add3(mul3(s1, Math.cos(ang)), mul3(s2, Math.sin(ang)));
        ring.push(plant.vert(add3(c, mul3(d, rad)), d, [q / 3, 1 - t], col, t, phase));
      }
      rings.push(ring);
    }
    for (let i = 0; i < segs; i++) {
      for (let q = 0; q < 3; q++) {
        const q2 = (q + 1) % 3;
        plant.quad(rings[i][q], rings[i][q2], rings[i + 1][q2], rings[i + 1][q]);
      }
    }

    // leaves: a pointed oval arching out from low on the stem
    const leafCount = s.detail === 'low' ? Math.min(1, def.leaves) : def.leaves;
    for (let l = 0; l < leafCount; l++) {
      const at = 0.04 + 0.2 * rnd() + l * 0.05;
      const p0 = pos(at);
      const ang = a + (l / Math.max(1, leafCount)) * Math.PI * 2 + rnd() * 1.2;
      const od: V3 = [Math.cos(ang), 0, Math.sin(ang)];
      const sd: V3 = [-od[2], 0, od[0]];
      const len = H * def.leafLen * (0.8 + 0.4 * rnd());
      const wid = (kind === 'lavender' ? 0.004 : kind === 'tulip' ? 0.016 : 0.012) * Math.min(2, H / 0.35 + 0.3);
      const lc = jitterLight(look.leaf, rnd());
      const samples = [[0, 0], [0.35, 0.55], [0.7, 0.45], [1, 0]] as const;
      const cols: number[][] = [];
      for (const [sp, wf] of samples) {
        const out = len * sp * (def.leafUp > 1 ? 0.35 : 1);
        const upv = len * (def.leafUp * sp - 0.55 * sp * sp);
        const c = add3(p0, add3(mul3(od, out), [0, Math.max(0, upv), 0]));
        const nn = norm3(add3(cross3(sd, od), [0, 0.8, 0]));
        const fr = clamp01(at + sp * 0.12);
        cols.push(wf === 0 ? [plant.vert(c, nn, [0.5, 1 - sp], lc, fr, phase)] : [plant.vert(sub3(c, mul3(sd, wid * wf)), nn, [0.2, 1 - sp], lc, fr, phase), plant.vert(add3(c, mul3(sd, wid * wf)), nn, [0.8, 1 - sp], lc, fr, phase)]);
      }
      plant.tri(cols[0][0], cols[1][0], cols[1][1]);
      plant.quad(cols[1][0], cols[2][0], cols[2][1], cols[1][1]);
      plant.tri(cols[2][0], cols[3][0], cols[2][1]);
    }

    // head
    const head = pos(1);
    const axis = norm3(add3(tan(1), mul3(dir, def.tilt)));
    const ref: V3 = Math.abs(axis[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    const u = norm3(cross3(axis, ref));
    const w = cross3(axis, u);
    const petalRgb = look.picture ? [1, 1, 1] : look.petal.length ? look.petal : MIX_PALETTE[Math.floor(rnd() * MIX_PALETTE.length)];
    const jp = rnd();
    const size = def.size * s.petalSize * (0.85 + 0.3 * rnd());
    const pColor = (t: number, jj: number): Rgb => petalTint(petalRgb, jj, t);
    const headFrac = 1;

    if (kind === 'lavender') {
      // a spike of small florets spiralling up the top of the stem
      const spike = H * 0.38;
      const base = sub3(head, mul3(axis, spike));
      const N = { low: 10, normal: 17, high: 26 }[s.detail];
      for (let f = 0; f < N * 2; f++) {
        const t = ((f >> 1) + 0.5) / N;
        const phi = f * 2.4 + (f & 1) * Math.PI;
        const rd = add3(mul3(u, Math.cos(phi)), mul3(w, Math.sin(phi)));
        const c = add3(base, mul3(axis, spike * t));
        const tw = cross3(axis, rd);
        const fs = size * (1.6 - 0.7 * t);
        const fsz = fs * (0.9 + 0.2 * hash01(f * 13 + s.seed));
        const col = pColor(t, hash01(f * 7 + s.seed * 3 + jp));
        const nn = norm3(add3(rd, mul3(axis, 0.4)));
        const st = clamp01(1 - spike * (1 - t) / H);
        const vs = [
          petals.vert(add3(c, mul3(rd, 0.002)), nn, [0.5, 1], col, st, phase),
          petals.vert(add3(add3(c, mul3(rd, fsz * 0.5)), mul3(tw, fsz * 0.45)), nn, [0, 0.5], col, st, phase),
          petals.vert(add3(add3(c, mul3(rd, fsz * 0.5)), mul3(tw, -fsz * 0.45)), nn, [1, 0.5], col, st, phase),
          petals.vert(add3(add3(c, mul3(rd, fsz * 0.9)), mul3(axis, fsz * 0.9)), nn, [0.5, 0], col, st, phase),
        ];
        petals.quad(vs[0], vs[1], vs[3], vs[2]);
      }
      continue;
    }

    const count = s.petalCount > 0 ? Math.round(s.petalCount) : def.petals;
    const layers = kind === 'poppy' ? 2 : 1;
    for (let ly = 0; ly < layers; ly++) {
      for (let q = 0; q < count; q++) {
        const phi = ((q + (ly ? 0.5 : 0) + (hash01(q * 31 + k * 7 + s.seed) - 0.5) * 0.2) / count) * Math.PI * 2;
        const rd = add3(mul3(u, Math.cos(phi)), mul3(w, Math.sin(phi)));
        const tw = cross3(axis, rd);
        const sz = size * (ly ? 0.75 : 1) * (0.92 + 0.16 * hash01(q * 17 + k * 5 + s.seed));
        const lift = ly ? 0.15 * sz : 0;
        const rowsIdx: number[][] = [];
        const P = def.profile;
        for (let i = 0; i < P.length; i++) {
          const [o, h, hw] = P[i];
          const c = add3(head, add3(add3(mul3(rd, o * sz), mul3(axis, h * sz + lift)), [0, 0, 0]));
          const nn = norm3(add3(mul3(rd, 0.5 - h * 0.2), mul3(axis, 0.6 + h * 0.2)));
          const v = 1 - i / (P.length - 1);
          const shade = pColor(i / (P.length - 1), hash01(q * 3 + k * 19 + s.seed));
          rowsIdx.push(hw === 0 ? [petals.vert(c, nn, [0.5, 1 - v], shade, headFrac, phase)] : [petals.vert(sub3(c, mul3(tw, hw * sz)), nn, [0.5 - hw * 0.5, 1 - v], shade, headFrac, phase), petals.vert(add3(c, mul3(tw, hw * sz)), nn, [0.5 + hw * 0.5, 1 - v], shade, headFrac, phase)]);
        }
        for (let i = 0; i < rowsIdx.length - 1; i++) {
          const A = rowsIdx[i], B = rowsIdx[i + 1];
          if (B.length === 1) petals.tri(A[0], A[1], B[0]);
          else petals.quad(A[0], A[1], B[1], B[0]);
        }
      }
    }

    // centre: a small domed disc
    if (def.centre > 0) {
      const cr = def.centre * Math.max(0.6, s.petalSize) * (0.9 + 0.2 * rnd());
      const cc = jitterLight(look.centre, rnd());
      const top = add3(head, mul3(axis, cr * 0.7 + 0.002));
      const hubN = norm3(add3(axis, [0, 0.2, 0]));
      const hub = plant.vert(top, hubN, [0.5, 0.5], cc, headFrac, phase);
      const ring: number[] = [];
      const M = s.detail === 'low' ? 6 : 8;
      for (let q = 0; q < M; q++) {
        const phi = (q / M) * Math.PI * 2;
        const rd = add3(mul3(u, Math.cos(phi)), mul3(w, Math.sin(phi)));
        ring.push(plant.vert(add3(add3(head, mul3(rd, cr)), mul3(axis, 0.002)), norm3(add3(rd, axis)), [0.5 + Math.cos(phi) * 0.5, 0.5 + Math.sin(phi) * 0.5], mul3(cc as V3, 0.8), headFrac, phase));
      }
      for (let q = 0; q < M; q++) plant.tri(hub, ring[q], ring[(q + 1) % M]);
    } else if (kind === 'tulip') {
      // a darker inside so the cup does not look empty from above
      const cc = jitterLight(look.centre, rnd());
      const tipC = add3(head, mul3(axis, size * 0.7));
      const v = plant.vert(tipC, axis, [0.5, 0.5], cc, headFrac, phase);
      const ring: number[] = [];
      for (let q = 0; q < 5; q++) {
        const phi = (q / 5) * Math.PI * 2;
        const rd = add3(mul3(u, Math.cos(phi)), mul3(w, Math.sin(phi)));
        ring.push(plant.vert(add3(head, add3(mul3(rd, size * 0.22), mul3(axis, size * 0.2))), axis, [0.5, 0.5], cc, headFrac, phase));
      }
      for (let q = 0; q < 5; q++) plant.tri(v, ring[q], ring[(q + 1) % 5]);
    }
  }
  // stems and leaves are drawn opaque; the petals may carry a picture with see-through edges
  return { plant: plant.build('opaque'), petals: petals.build('mask'), height: H0 };
}

const cache = new Map<string, FlowerMeshes>();
export function getFlowers(s: FlowerShape, look: FlowerLook): FlowerMeshes {
  return remember(cache, flowerKey(s, look), 40, () => buildFlowers(s, look));
}
export const clearFlowerCache = (): void => cache.clear();
