/**
 * The built-in ivy leaf of Climbing Plant: a real lobed outline (five points), folded along the middle rib, the lobes curling down a
 * little. Pure. In its own frame the stalk joins at the origin, the tip is at y = 1, x is across and z is out of the leaf; the leaf is
 * about one unit wide and long. Both sides are seen (the mesh material is double sided), so there is one set of triangles.
 */

export interface LeafShape {
  /** xyz per vertex. */
  positions: Float32Array;
  /** Unit normals, smooth. */
  normals: Float32Array;
  indices: Uint32Array;
  /** Per vertex, how light the colour is there: the middle rib and the veins are lighter, the edge a little darker. */
  tone: Float32Array;
  /** 0..1 per vertex: how much the colour there leans to the yellow of the rib. */
  rib: Float32Array;
}

/** Right half of the outline, from the notch at the stalk to the tip (x, y). */
const OUTLINE: [number, number][] = [
  [0.31, -0.03], // lower lobe
  [0.31, 0.18], // notch
  [0.54, 0.38], // side lobe
  [0.28, 0.54], // notch
  [0.19, 0.74], // shoulder
];
/** The rib, from the stalk to the tip. */
const RIB: number[] = [0.07, 0.33, 0.6, 1.0];
const FOLD = 0.3, CURL = 0.34, ARCH = 0.16;

const height = (x: number, y: number): number => FOLD * Math.abs(x) - CURL * x * x - ARCH * (y - 0.35) * (y - 0.35);
const slopeX = (x: number): number => FOLD * Math.sign(x) - 2 * CURL * x;
const slopeY = (y: number): number => -2 * ARCH * (y - 0.35);

let built: LeafShape | null = null;

export function ivyLeaf(): LeafShape {
  if (built) return built;
  const pos: number[] = [], nrm: number[] = [], tone: number[] = [], rib: number[] = [], idx: number[] = [];
  const vertex = (x: number, y: number, t: number, r: number): number => {
    pos.push(x, y, height(x, y));
    const gx = slopeX(x), gy = slopeY(y), l = Math.hypot(gx, gy, 1);
    nrm.push(-gx / l, -gy / l, 1 / l);
    tone.push(t);
    rib.push(r);
    return pos.length / 3 - 1;
  };
  const mid = RIB.map((y, k) => vertex(0, y, k === 3 ? 0.95 : 1.2, k === 3 ? 0.15 : 0.75 - k * 0.12));
  for (const side of [1, -1]) {
    // the lobe tips carry a little of the rib colour: the veins run out to them
    const [b, s1, l, s2, sh] = OUTLINE.map(([x, y], k) => vertex(side * x, y, k === 1 || k === 3 ? 0.9 : 0.98, k === 2 ? 0.25 : 0));
    const tris = [
      [mid[0], b, s1], [mid[0], s1, mid[1]], [mid[1], s1, l], [mid[1], l, s2], [mid[1], s2, mid[2]], [mid[2], s2, sh], [mid[2], sh, mid[3]],
    ];
    for (const [a, c, d] of tris) {
      if (side > 0) idx.push(a, c, d);
      else idx.push(a, d, c);
    }
  }
  built = { positions: new Float32Array(pos), normals: new Float32Array(nrm), indices: Uint32Array.from(idx), tone: new Float32Array(tone), rib: new Float32Array(rib) };
  return built;
}
