/**
 * Data wires as points and back: colour lists (palette), detected boxes (regions), and the poses of people, faces and animals.
 *
 * Each kind becomes one point per item (a colour, a box centre, a joint or landmark), carrying its numbers as named values so the point
 * nodes (Jitter, Noise Move, Attractor, Set Attribute...) can reshape them. The points remember the original in `from`, so the way back puts the
 * MOVED points and values into a copy of it: whatever the points did not change comes back as the very same numbers. Points that did not
 * come from that kind (or lost points on the way) are turned into the nearest honest equivalent, described on each way in points-rules.ts.
 * Pure CPU maths. Positions follow the picture rule of lib/points.ts: 4 units wide, centred, y up, z = 0 (v runs down, so y = (0.5 - v) * 4 / aspect).
 */
import type { AnimalOne, AnimalValue, BodyPerson, BodyValue, FacePerson, FaceValue, PaletteValue, PointAttr, PointsValue, Region, RegionsValue } from '../types';
import { makePoints } from './points';

const W = 4;
/** Most colours a palette made of other points keeps (spread evenly over the points). */
export const MAX_PALETTE_COLORS = 256;
const f32 = Math.fround;

const attr1 = (data: Float32Array): PointAttr => ({ size: 1, data });
const attr2 = (data: Float32Array): PointAttr => ({ size: 2, data });
const attr4 = (data: Float32Array): PointAttr => ({ size: 4, data });
const WHITE = new Float32Array([1, 1, 1, 1]);
/** The number the card-free value `orig` became as a float32, kept as `orig` when `now` is still that same float32 (so nothing that was not moved drifts). */
const keep = (now: number, orig: number): number => (now === f32(orig) ? orig : now);

/** Items spread over `n` points get this value from `attrs` (a 1-value attr), or the fallback. */
const read1 = (pv: PointsValue, name: string, i: number, fallback: number): number => {
  const a = pv.attrs[name];
  return a && a.size === 1 && i < a.data.length ? a.data[i] : fallback;
};

/* ------------------------------------------------------------------------------------------ */
/* Palette                                                                                      */
/* ------------------------------------------------------------------------------------------ */

/** One point per colour, laid out in a row from left to right (x = -2 to 2) at y = 0, coloured with the colour (a stop's 4th number is its opacity). */
export function pointsFromPalette(p: PaletteValue): PointsValue {
  const n = p.colors.length;
  const P = new Float32Array(n * 3);
  const Cd = new Float32Array(n * 4);
  const gap = n > 1 ? W / (n - 1) : W;
  for (let i = 0; i < n; i++) {
    P[i * 3] = n > 1 ? -W / 2 + i * gap : 0;
    const c = p.colors[i] as number[];
    Cd[i * 4] = c[0];
    Cd[i * 4 + 1] = c[1];
    Cd[i * 4 + 2] = c[2];
    Cd[i * 4 + 3] = c[3] ?? 1;
  }
  const size = new Float32Array(n).fill(Math.min(0.6, gap * 0.8));
  const id = new Float32Array(n);
  for (let i = 0; i < n; i++) id[i] = i;
  return makePoints(P, { Cd: attr4(Cd), size: attr1(size), id: attr1(id) }, { from: { kind: 'palette', palette: p } });
}

/** The colours of the points in point order. Points that came from a palette (same count) give it back with the moved colours; others give their colours (at most MAX_PALETTE_COLORS, spread evenly; white where a point has none). */
export function pointsToPalette(pv: PointsValue): PaletteValue {
  const Cd = pv.attrs.Cd && pv.attrs.Cd.size === 4 ? pv.attrs.Cd.data : null;
  const from = pv.from?.kind === 'palette' && pv.from.palette.colors.length === pv.count ? pv.from.palette : null;
  const n = from ? pv.count : Math.min(pv.count, MAX_PALETTE_COLORS);
  const colors: PaletteValue['colors'] = [];
  for (let k = 0; k < n; k++) {
    const i = from || pv.count <= MAX_PALETTE_COLORS ? k : Math.floor((k * pv.count) / n);
    const d = Cd ?? WHITE;
    const o = Cd ? i * 4 : 0;
    if (from) {
      const orig = from.colors[i] as number[];
      const c: number[] = [keep(d[o], orig[0]), keep(d[o + 1], orig[1]), keep(d[o + 2], orig[2])];
      const a = keep(d[o + 3], orig[3] ?? 1);
      if (orig.length > 3 || a !== 1) c.push(a);
      if (orig.length > 4) c.push(orig[4]);
      colors.push(c as [number, number, number]);
    } else colors.push([d[o], d[o + 1], d[o + 2]]);
  }
  return { kind: 'palette', colors };
}

/* ------------------------------------------------------------------------------------------ */
/* Regions                                                                                      */
/* ------------------------------------------------------------------------------------------ */

const px = (u: number) => (u - 0.5) * W;
const py = (v: number, aspect = 1) => ((0.5 - v) * W) / aspect;
const unpx = (x: number) => x / W + 0.5;
const unpy = (y: number, aspect = 1) => 0.5 - (y * aspect) / W;

/**
 * One point per box, at its centre (the picture rule above, as if the frame were square), with `w` and `h` (the box's width and height, 0..1 of
 * the frame), `id`, `score` and `size`. Labels and landmarks stay in `from`.
 */
export function pointsFromRegions(r: RegionsValue): PointsValue {
  const n = r.items.length;
  const P = new Float32Array(n * 3), w = new Float32Array(n), h = new Float32Array(n), id = new Float32Array(n), score = new Float32Array(n), size = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const b = r.items[i].box;
    P[i * 3] = px((b[0] + b[2]) / 2);
    P[i * 3 + 1] = py((b[1] + b[3]) / 2);
    w[i] = b[2] - b[0];
    h[i] = b[3] - b[1];
    id[i] = r.items[i].id;
    score[i] = r.items[i].score;
    size[i] = Math.max(0.05, Math.min(w[i], h[i]) * W * 0.5);
  }
  return makePoints(P, { w: attr1(w), h: attr1(h), id: attr1(id), score: attr1(score), size: attr1(size) }, { from: { kind: 'regions', regions: r } });
}

/** Boxes from points. Points that came from regions give them back moved (and resized by their `w` / `h`), with labels and landmarks (which move with the box). Other points become small boxes: `w` / `h` if they have them, else their `size`, else 4% of the frame. */
export function pointsToRegions(pv: PointsValue): RegionsValue {
  const from = pv.from?.kind === 'regions' && pv.from.regions.items.length === pv.count ? pv.from.regions : null;
  const items: Region[] = [];
  for (let i = 0; i < pv.count; i++) {
    const o = from?.items[i];
    const sz = read1(pv, 'size', i, 0.04 * W) / W;
    const w = read1(pv, 'w', i, sz), h = read1(pv, 'h', i, sz);
    const cx = unpx(pv.P[i * 3]), cy = unpy(pv.P[i * 3 + 1]);
    if (o) {
      const ob = o.box;
      const same = pv.P[i * 3] === f32(px((ob[0] + ob[2]) / 2)) && pv.P[i * 3 + 1] === f32(py((ob[1] + ob[3]) / 2));
      const ow = ob[2] - ob[0], oh = ob[3] - ob[1];
      const nw = keep(w, ow), nh = keep(h, oh);
      const dx = same ? 0 : cx - (ob[0] + ob[2]) / 2, dy = same ? 0 : cy - (ob[1] + ob[3]) / 2;
      const box: [number, number, number, number] = same && nw === ow && nh === oh ? [...ob] : [(same ? (ob[0] + ob[2]) / 2 : cx) - nw / 2, (same ? (ob[1] + ob[3]) / 2 : cy) - nh / 2, (same ? (ob[0] + ob[2]) / 2 : cx) + nw / 2, (same ? (ob[1] + ob[3]) / 2 : cy) + nh / 2];
      const r: Region = { ...o, box, id: Math.round(read1(pv, 'id', i, o.id)), score: keep(read1(pv, 'score', i, o.score), o.score) };
      if (o.points && (dx || dy)) r.points = o.points.map(([x, y]) => [x + dx, y + dy] as [number, number]);
      items.push(r);
    } else {
      items.push({ id: Math.round(read1(pv, 'id', i, i)), label: 'point', score: read1(pv, 'score', i, 1), box: [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2] });
    }
  }
  return { kind: 'regions', items };
}

/* ------------------------------------------------------------------------------------------ */
/* Poses: bodies, faces, animals                                                                */
/* ------------------------------------------------------------------------------------------ */

/** Where each item (person, face, animal) starts in the points, and how many points it has. */
function ranges(lens: number[]): [number, number][] {
  const out: [number, number][] = [];
  let at = 0;
  for (const l of lens) {
    out.push([at, l]);
    at += l;
  }
  return out;
}
const total = (lens: number[]) => lens.reduce((a, b) => a + b, 0);

/** Points with the scene position of `n` things in a row of groups; each group's index and the point's index inside it ride along as `item` and `id`. */
function poseAttrs(lens: number[], size: number, extra: Record<string, PointAttr>): Record<string, PointAttr> {
  const n = total(lens);
  const id = new Float32Array(n), item = new Float32Array(n);
  let at = 0;
  lens.forEach((l, g) => {
    for (let k = 0; k < l; k++, at++) {
      id[at] = k;
      item[at] = g;
    }
  });
  return { id: attr1(id), item: attr1(item), size: attr1(new Float32Array(n).fill(size)), ...extra };
}


/* Body ------------------------------------------------------------------------------------- */

/**
 * One point per joint, at its 3D place in metres (scene axes, centred between the hips: move a point and the joint moves). Values: `id` (joint
 * number), `item` (which person), `visibility`, and `image` (the joint's place in the picture, 0..1; Set Attribute or a node can change it).
 */
export function pointsFromBody(b: BodyValue): PointsValue {
  const lens = b.people.map((p) => p.world.length);
  const n = total(lens);
  const P = new Float32Array(n * 3), vis = new Float32Array(n), img = new Float32Array(n * 2);
  let at = 0;
  for (const p of b.people) {
    for (let k = 0; k < p.world.length; k++, at++) {
      P.set(p.world[k], at * 3);
      vis[at] = p.visibility[k] ?? 1;
      img[at * 2] = p.image[k]?.[0] ?? 0;
      img[at * 2 + 1] = p.image[k]?.[1] ?? 0;
    }
  }
  return makePoints(P, poseAttrs(lens, 0.04, { visibility: attr1(vis), image: attr2(img) }), { from: { kind: 'body', body: b } });
}

/** Poses from points. From a body (same count): the moved joints. Other points: every 33 points make one person (world = the point, picture place from x and y, fully visible). */
export function pointsToBody(pv: PointsValue): BodyValue {
  const from = pv.from?.kind === 'body' && total(pv.from.body.people.map((p) => p.world.length)) === pv.count ? pv.from.body : null;
  const img = pv.attrs.image?.size === 2 ? pv.attrs.image.data : null;
  const people: BodyPerson[] = [];
  const mk = (lo: number, len: number, o?: BodyPerson): BodyPerson => {
    const world: [number, number, number][] = [], image: [number, number][] = [], visibility: number[] = [];
    for (let k = 0; k < len; k++) {
      const i = lo + k;
      const w = [pv.P[i * 3], pv.P[i * 3 + 1], pv.P[i * 3 + 2]] as [number, number, number];
      world.push(o ? (w.map((v, a) => keep(v, o.world[k][a])) as [number, number, number]) : w);
      const iu = img ? img[i * 2] : unpx(w[0]), iv = img ? img[i * 2 + 1] : unpy(w[1]);
      image.push(o ? [keep(iu, o.image[k]?.[0] ?? 0), keep(iv, o.image[k]?.[1] ?? 0)] : [iu, iv]);
      visibility.push(o ? keep(read1(pv, 'visibility', i, 1), o.visibility[k] ?? 1) : read1(pv, 'visibility', i, 1));
    }
    return o ? { ...o, world, image, visibility } : { world, image, visibility, score: 1 };
  };
  if (from) ranges(from.people.map((p) => p.world.length)).forEach(([lo, len], g) => people.push(mk(lo, len, from.people[g])));
  else for (let lo = 0; lo + 33 <= pv.count; lo += 33) people.push(mk(lo, 33));
  return { kind: 'body', people };
}

/* Face ------------------------------------------------------------------------------------- */

/** One point per face landmark (478 per face), where it is in the picture (the picture rule above, as if the frame were square), with `id` (landmark number) and `item` (which face). Expressions and head turn stay in `from`. */
export function pointsFromFace(f: FaceValue): PointsValue {
  const lens = f.faces.map((x) => x.points.length);
  const P = new Float32Array(total(lens) * 3);
  let at = 0;
  for (const face of f.faces) for (const [u, v] of face.points) {
    P[at * 3] = px(u);
    P[at * 3 + 1] = py(v);
    at++;
  }
  return makePoints(P, poseAttrs(lens, 0.012, {}), { from: { kind: 'face', face: f } });
}

/** Faces from points. From a face (same count): the moved landmarks, the box following the average move, expressions and head kept. Other points: every 478 make one face. */
export function pointsToFace(pv: PointsValue): FaceValue {
  const from = pv.from?.kind === 'face' && total(pv.from.face.faces.map((x) => x.points.length)) === pv.count ? pv.from.face : null;
  const faces: FacePerson[] = [];
  const mk = (lo: number, len: number, o?: FacePerson): FacePerson => {
    const points: [number, number][] = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, dx = 0, dy = 0;
    for (let k = 0; k < len; k++) {
      const i = lo + k;
      const u = unpx(pv.P[i * 3]), v = unpy(pv.P[i * 3 + 1]);
      const q: [number, number] = o ? [pv.P[i * 3] === f32(px(o.points[k][0])) ? o.points[k][0] : u, pv.P[i * 3 + 1] === f32(py(o.points[k][1])) ? o.points[k][1] : v] : [u, v];
      if (o) {
        dx += q[0] - o.points[k][0];
        dy += q[1] - o.points[k][1];
      }
      points.push(q);
      x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]);
    }
    if (o) return { ...o, points, box: dx || dy ? { ...o.box, x: o.box.x + dx / Math.max(1, len), y: o.box.y + dy / Math.max(1, len) } : o.box };
    return { expressions: {}, head: [0, 0, 0, 1], box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, points, score: 1 };
  };
  if (from) ranges(from.faces.map((x) => x.points.length)).forEach(([lo, len], g) => faces.push(mk(lo, len, from.faces[g])));
  else for (let lo = 0; lo + 478 <= pv.count; lo += 478) faces.push(mk(lo, 478));
  return { kind: 'face', faces };
}

/* Animal ----------------------------------------------------------------------------------- */

/** One point per animal landmark (17 per animal), where it is in the picture (the picture's own shape: y = (0.5 - v) * 4 / aspect), with `id` (landmark number), `item` (which animal) and `score` (how sure the finder was). */
export function pointsFromAnimal(a: AnimalValue): PointsValue {
  const lens = a.animals.map((x) => x.points.length);
  const n = total(lens);
  const P = new Float32Array(n * 3), score = new Float32Array(n);
  let at = 0;
  for (const an of a.animals) {
    for (let k = 0; k < an.points.length; k++, at++) {
      P[at * 3] = px(an.points[k][0]);
      P[at * 3 + 1] = py(an.points[k][1], an.aspect || 1);
      score[at] = an.scores[k] ?? 1;
    }
  }
  return makePoints(P, poseAttrs(lens, 0.04, { score: attr1(score) }), { from: { kind: 'animal', animal: a } });
}

/** Animals from points. From an animal (same count): the moved landmarks, the box following the average move. Other points: every 17 make one animal. */
export function pointsToAnimal(pv: PointsValue): AnimalValue {
  const from = pv.from?.kind === 'animal' && total(pv.from.animal.animals.map((x) => x.points.length)) === pv.count ? pv.from.animal : null;
  const animals: AnimalOne[] = [];
  const mk = (lo: number, len: number, o?: AnimalOne): AnimalOne => {
    const asp = o?.aspect || 1;
    const points: [number, number][] = [], scores: number[] = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, dx = 0, dy = 0;
    for (let k = 0; k < len; k++) {
      const i = lo + k;
      const u = unpx(pv.P[i * 3]), v = unpy(pv.P[i * 3 + 1], asp);
      const q: [number, number] = o ? [pv.P[i * 3] === f32(px(o.points[k][0])) ? o.points[k][0] : u, pv.P[i * 3 + 1] === f32(py(o.points[k][1], asp)) ? o.points[k][1] : v] : [u, v];
      if (o) {
        dx += q[0] - o.points[k][0];
        dy += q[1] - o.points[k][1];
      }
      points.push(q);
      scores.push(o ? keep(read1(pv, 'score', i, 1), o.scores[k] ?? 1) : read1(pv, 'score', i, 1));
      x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]);
    }
    if (o) {
      const mx = dx / Math.max(1, len), my = dy / Math.max(1, len);
      return { ...o, points, scores, box: dx || dy ? [o.box[0] + mx, o.box[1] + my, o.box[2] + mx, o.box[3] + my] : o.box };
    }
    return { points, scores, box: [x0, y0, x1, y1], score: 1, aspect: 1 };
  };
  if (from) ranges(from.animals.map((x) => x.points.length)).forEach(([lo, len], g) => animals.push(mk(lo, len, from.animals[g])));
  else for (let lo = 0; lo + 17 <= pv.count; lo += 17) animals.push(mk(lo, 17));
  return { kind: 'animal', animals };
}

