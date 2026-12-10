/**
 * Image to 3D as a real triangle mesh, for the 3D Model wire (Image to 3D's "3D Model" output).
 *
 * Same units as the ray-marched picture: the picture's longer side is 2 units, centred on the origin, the picture's top is +y, the
 * front face (the picture) sits at z = -thickness / 2 and faces -z (toward the viewer in engine space: x right, y up, z into the screen).
 *
 * How it is meshed (input: a coverage grid, one alpha value per cell, at most 256 cells on the long side):
 *  - Extrude, blocky edge style: every filled cell is part of the front and back faces (merged into one rectangle per run of filled
 *    cells in a row, so a plain picture is a few hundred triangles) and a wall quad stands on every cell edge between a filled and an
 *    empty cell. Pixel art keeps its square corners.
 *  - Extrude, smooth edge style: marching squares on the centres of the cells. The outline crosses each edge between a filled and an
 *    empty centre at the spot the alpha says (half way for a hard-edged picture), so curves are not stair-stepped. The faces are
 *    clipped to that outline and the walls follow it, with normals from the slope of the coverage so the wall shades round. Squares
 *    that are fully inside are merged per row like the blocky faces.
 *  - Lathe: the radius of every row is its farthest filled cell from the vertical centre line (as the picture's own lathe does), spun
 *    around the vertical axis. Smooth = rings joined row to row, blocky = a stepped profile. The top and bottom are closed with caps.
 *
 * Materials (groups): 0 the picture's front face, 1 the back face, 2 the walls. The picture is a live texture (ModelTexture.image), so
 * the mesh holds the picture it was built with; the node builds again when the picture changes (the coverage grid is cached).
 *
 * Not in the mesh: Bevel, relief from a Depth map, Displace map and the deform effects (they only exist in the ray-marched picture).
 */
import { computeBounds, type ModelMaterial, type ModelTexture, type ParsedModel } from './gen-model';
import { gridFor, type Grid } from './gen-sdf2d';
import type { ImageValue, NodeGpu } from '../types';

export const IMAGE_MESH_MAX_CELLS = 256;
export const LATHE_SEGMENTS = 64;

export interface ImageMeshOptions {
  /** Coverage per cell, 0..1 (the picture's alpha), row 0 = the top of the picture. */
  coverage: ArrayLike<number>;
  gw: number;
  gh: number;
  /** Half the picture's size in units (the longer side is 1, so 2 units wide in all). */
  hx: number;
  hy: number;
  /** Cells with more coverage than this are filled. */
  threshold: number;
  mode: 'extrude' | 'lathe';
  /** Cell-edge walls (true) or an outline that follows the coverage (false). */
  blocky: boolean;
  depth: number;
  sides: 'edge-pixels' | 'colour' | 'image' | 'darkened';
  sideColor: readonly number[];
  darken: number;
  backFace: 'same' | 'mirrored' | 'colour';
  backColor: readonly number[];
  /** The live pictures (null = not wired). `side` / `back` are the Side image / Back image wires. */
  picture: ImageValue | null;
  side: ImageValue | null;
  back: ImageValue | null;
  segments?: number;
}

type V2 = [number, number];

const tex = (image: ImageValue | null): ModelTexture | null => (image ? { data: new ArrayBuffer(0), mime: 'image/png', image } : null);
const mat = (texture: ModelTexture | null, c: readonly number[] = [1, 1, 1, 1]): ModelMaterial => ({
  baseColor: [c[0] ?? 1, c[1] ?? 1, c[2] ?? 1, 1],
  doubleSided: false,
  alphaMode: 'opaque',
  alphaCutoff: 0.5,
  texture,
});

/** Vertices and per-group triangle lists; windings are fixed up against the vertex normals (as primitive-mesh.ts does). */
class Mesh {
  pos: number[] = [];
  nrm: number[] = [];
  uv: number[] = [];
  groups: number[][] = [[], [], []];

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): number {
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.uv.push(u, v);
    return this.pos.length / 3 - 1;
  }

  tri(g: number, a: number, b: number, c: number): void {
    const P = this.pos;
    const N = this.nrm;
    const ux = P[b * 3] - P[a * 3];
    const uy = P[b * 3 + 1] - P[a * 3 + 1];
    const uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3];
    const vy = P[c * 3 + 1] - P[a * 3 + 1];
    const vz = P[c * 3 + 2] - P[a * 3 + 2];
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    if (Math.hypot(cx, cy, cz) < 1e-12) return;
    const nx = N[a * 3] + N[b * 3] + N[c * 3];
    const ny = N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1];
    const nz = N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2];
    // engine space has z into the screen: a triangle facing along its normal has a cross product pointing against it
    if (cx * nx + cy * ny + cz * nz > 0) this.groups[g].push(a, c, b);
    else this.groups[g].push(a, b, c);
  }

  fan(g: number, ids: number[]): void {
    for (let i = 1; i < ids.length - 1; i++) this.tri(g, ids[0], ids[i], ids[i + 1]);
  }

  finish(materials: ModelMaterial[]): ParsedModel {
    const positions = new Float32Array(this.pos);
    const vertexCount = positions.length / 3;
    const idx: number[] = [];
    const groups: ParsedModel['groups'] = [];
    this.groups.forEach((list, material) => {
      if (!list.length) return;
      groups.push({ start: idx.length, count: list.length, material });
      for (const i of list) idx.push(i);
    });
    const indices = Uint32Array.from(idx);
    return {
      positions,
      normals: new Float32Array(this.nrm),
      uvs: new Float32Array(this.uv),
      colors: new Uint8Array(vertexCount * 4).fill(255),
      indices,
      groups,
      materials,
      bounds: vertexCount ? computeBounds(positions) : { min: [0, 0, 0], max: [0, 0, 0] },
      vertexCount,
      triangleCount: indices.length / 3,
      hasUVs: true,
      hasColors: false,
      notes: [],
    };
  }
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The three materials of an extruded picture (front, back, walls). */
function extrudeMaterials(o: ImageMeshOptions): ModelMaterial[] {
  const pic = tex(o.picture);
  const front = mat(pic);
  let back: ModelMaterial;
  if (o.back) back = mat(tex(o.back));
  else if (o.backFace === 'colour') back = mat(null, o.backColor);
  else back = mat(pic);
  let wall: ModelMaterial;
  if (o.sides === 'colour') wall = mat(null, o.sideColor);
  else if (o.sides === 'image') wall = o.side ? mat(tex(o.side)) : mat(null, o.sideColor);
  else if (o.sides === 'darkened') wall = mat(pic, [o.darken, o.darken, o.darken, 1]);
  else wall = mat(pic);
  return [front, back, wall];
}

export function buildImageMesh(o: ImageMeshOptions): ParsedModel {
  return o.mode === 'lathe' ? buildLathe(o) : buildExtrude(o);
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Extrude
// ---------------------------------------------------------------------------------------------------------------------------------

function buildExtrude(o: ImageMeshOptions): ParsedModel {
  const { gw, gh, hx, hy, threshold } = o;
  const hd = Math.max(0.005, o.depth) / 2;
  const m = new Mesh();
  const W = 2 * hx;
  const H = 2 * hy;
  const cov = (i: number, j: number) => (i < 0 || j < 0 || i >= gw || j >= gh ? 0 : o.coverage[j * gw + i]);
  const filled = (i: number, j: number) => cov(i, j) > threshold;
  const uOf = (x: number) => x / W + 0.5;
  const vOf = (y: number) => 0.5 - y / H;
  const mirrorBack = o.backFace === 'mirrored' || !!o.back;
  const sideWrap = o.sides === 'image' && !!o.side;

  /** The picture's front face and its back face over one flat polygon (in order). */
  const face = (pts: V2[]): void => {
    const f = pts.map(([x, y]) => m.vert(x, y, -hd, 0, 0, -1, clamp01(uOf(x)), clamp01(vOf(y))));
    m.fan(0, f);
    const b = pts.map(([x, y]) => m.vert(x, y, hd, 0, 0, 1, clamp01(mirrorBack ? 1 - uOf(x) : uOf(x)), clamp01(vOf(y))));
    m.fan(1, b);
  };

  /** A wall quad along (x0,y0)-(x1,y1) with a normal per end; `uv0` / `uv1` are the edge-pixel coordinates (just inside the picture). */
  const wall = (a: V2, b: V2, na: V2, nb: V2, uva: V2, uvb: V2): void => {
    let ua = uva[0];
    let ub = uvb[0];
    let va = uva[1];
    let vb = uvb[1];
    if (sideWrap) {
      // the Side image wraps once around the outline; a quad that spans the seam is flattened to one column
      ua = (Math.atan2(a[1], a[0]) / (Math.PI * 2) + 1) % 1;
      ub = (Math.atan2(b[1], b[0]) / (Math.PI * 2) + 1) % 1;
      if (Math.abs(ub - ua) > 0.5) ub = ua;
    }
    const vz = (z: number, side: number) => (sideWrap ? (z < 0 ? 0 : 1) : side);
    const a0 = m.vert(a[0], a[1], -hd, na[0], na[1], 0, ua, vz(-1, va));
    const b0 = m.vert(b[0], b[1], -hd, nb[0], nb[1], 0, ub, vz(-1, vb));
    const b1 = m.vert(b[0], b[1], hd, nb[0], nb[1], 0, ub, vz(1, vb));
    const a1 = m.vert(a[0], a[1], hd, na[0], na[1], 0, ua, vz(1, va));
    m.tri(2, a0, b0, b1);
    m.tri(2, a0, b1, a1);
  };

  const X = (i: number) => (i / gw - 0.5) * W; // x of the border before cell column i
  const Y = (j: number) => (0.5 - j / gh) * H; // y of the border above cell row j

  if (o.blocky) {
    // faces: one rectangle per run of filled cells in a row
    for (let j = 0; j < gh; j++) {
      let i = 0;
      while (i < gw) {
        if (!filled(i, j)) { i++; continue; }
        let e = i;
        while (e + 1 < gw && filled(e + 1, j)) e++;
        face([[X(i), Y(j)], [X(e + 1), Y(j)], [X(e + 1), Y(j + 1)], [X(i), Y(j + 1)]]);
        i = e + 1;
      }
    }
    // walls: the picture just inside the edge is the cell's own centre
    const cu = (i: number) => (i + 0.5) / gw;
    const cv = (j: number) => (j + 0.5) / gh;
    for (let j = 0; j < gh; j++) {
      for (const up of [true, false]) {
        let i = 0;
        while (i < gw) {
          if (!(filled(i, j) && !filled(i, j + (up ? -1 : 1)))) { i++; continue; }
          let e = i;
          while (e + 1 < gw && filled(e + 1, j) && !filled(e + 1, j + (up ? -1 : 1))) e++;
          const y = up ? Y(j) : Y(j + 1);
          const n: V2 = [0, up ? 1 : -1];
          wall([X(i), y], [X(e + 1), y], n, n, [cu(i), cv(j)], [cu(e), cv(j)]);
          i = e + 1;
        }
      }
    }
    for (let i = 0; i < gw; i++) {
      for (const left of [true, false]) {
        let j = 0;
        while (j < gh) {
          if (!(filled(i, j) && !filled(i + (left ? -1 : 1), j))) { j++; continue; }
          let e = j;
          while (e + 1 < gh && filled(i, e + 1) && !filled(i + (left ? -1 : 1), e + 1)) e++;
          const x = left ? X(i) : X(i + 1);
          const n: V2 = [left ? -1 : 1, 0];
          wall([x, Y(j)], [x, Y(e + 1)], n, n, [cu(i), cv(j)], [cu(i), cv(e)]);
          j = e + 1;
        }
      }
    }
  } else {
    smoothExtrude(o, face, wall);
  }
  return m.finish(extrudeMaterials(o));
}

/** Marching squares on the cell centres (see the file comment). Padded by one empty ring so the outline always closes. */
function smoothExtrude(
  o: ImageMeshOptions,
  face: (pts: V2[]) => void,
  wall: (a: V2, b: V2, na: V2, nb: V2, uva: V2, uvb: V2) => void,
): void {
  const { gw, gh, hx, hy, threshold } = o;
  const W = 2 * hx;
  const H = 2 * hy;
  const cov = (i: number, j: number) => (i < 0 || j < 0 || i >= gw || j >= gh ? 0 : o.coverage[j * gw + i]);
  const inside = (i: number, j: number) => cov(i, j) > threshold;
  const PX = (i: number) => ((i + 0.5) / gw - 0.5) * W;
  const PY = (j: number) => (0.5 - (j + 0.5) / gh) * H;
  // gradient of the coverage (pointing to where the picture gets more solid), x to the right, y UP
  const grad = (i: number, j: number): V2 => [(cov(i + 1, j) - cov(i - 1, j)) * 0.5, (cov(i, j - 1) - cov(i, j + 1)) * 0.5];
  // crossing on the lattice edge from (i0,j0) to (i1,j1) (always evaluated from the lower index so neighbours agree exactly)
  const cross = (i0: number, j0: number, i1: number, j1: number): { p: V2; n: V2 } => {
    const f0 = cov(i0, j0);
    const f1 = cov(i1, j1);
    const t = f1 === f0 ? 0.5 : Math.min(1, Math.max(0, (threshold - f0) / (f1 - f0)));
    const p: V2 = [PX(i0) + (PX(i1) - PX(i0)) * t, PY(j0) + (PY(j1) - PY(j0)) * t];
    const g0 = grad(i0, j0);
    const g1 = grad(i1, j1);
    let nx = -(g0[0] + (g1[0] - g0[0]) * t);
    let ny = -(g0[1] + (g1[1] - g0[1]) * t);
    const len = Math.hypot(nx, ny);
    if (len < 1e-6) {
      // flat coverage: the outline normal is the lattice edge direction away from the filled end
      nx = (i0 === i1 ? 0 : (f0 > f1 ? 1 : -1) * Math.sign(i1 - i0));
      ny = (j0 === j1 ? 0 : (f0 > f1 ? 1 : -1) * -Math.sign(j1 - j0));
    } else { nx /= len; ny /= len; }
    return { p, n: [nx, ny] };
  };

  const inRun: { j: number; i0: number; i1: number }[] = [];
  for (let j = -1; j < gh; j++) {
    let runStart = -2;
    for (let i = -1; i <= gw - 1; i++) {
      const c = [inside(i, j), inside(i + 1, j), inside(i + 1, j + 1), inside(i, j + 1)];
      const n = c.filter(Boolean).length;
      if (n === 4) {
        if (runStart === -2) runStart = i;
        if (i === gw - 1) { inRun.push({ j, i0: runStart, i1: i }); runStart = -2; }
        continue;
      }
      if (runStart !== -2) { inRun.push({ j, i0: runStart, i1: i - 1 }); runStart = -2; }
      if (n === 0) continue;
      // walk TL, TR, BR, BL; corners that are inside and the crossings of the edges between them make the polygon
      const corners: [number, number][] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      const poly: V2[] = [];
      const kind: ({ n: V2 } | null)[] = [];
      for (let k = 0; k < 4; k++) {
        const a = corners[k];
        const b = corners[(k + 1) % 4];
        if (c[k]) { poly.push([PX(a[0]), PY(a[1])]); kind.push(null); }
        if (c[k] !== c[(k + 1) % 4]) {
          // lower lattice index first
          const [p, q] = a[0] < b[0] || a[1] < b[1] ? [a, b] : [b, a];
          const cr = cross(p[0], p[1], q[0], q[1]);
          poly.push(cr.p);
          kind.push({ n: cr.n });
        }
      }
      face(poly);
      for (let k = 0; k < poly.length; k++) {
        const ka = kind[k];
        const kb = kind[(k + 1) % poly.length];
        if (!ka || !kb) continue;
        const a = poly[k];
        const b = poly[(k + 1) % poly.length];
        const inA: V2 = [clamp01(a[0] / W + 0.5 - (ka.n[0] * 0.75) / gw), clamp01(0.5 - a[1] / H + (ka.n[1] * 0.75) / gh)];
        const inB: V2 = [clamp01(b[0] / W + 0.5 - (kb.n[0] * 0.75) / gw), clamp01(0.5 - b[1] / H + (kb.n[1] * 0.75) / gh)];
        wall(a, b, ka.n, kb.n, inA, inB);
      }
    }
  }
  for (const r of inRun) face([[PX(r.i0), PY(r.j)], [PX(r.i1 + 1), PY(r.j)], [PX(r.i1 + 1), PY(r.j + 1)], [PX(r.i0), PY(r.j + 1)]]);
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Lathe
// ---------------------------------------------------------------------------------------------------------------------------------

/** The radius of every row in cells (0 = empty row): the farthest filled cell from the vertical centre line, as the picture's lathe. */
export function latheRadii(o: Pick<ImageMeshOptions, 'coverage' | 'gw' | 'gh' | 'threshold'>): number[] {
  const out: number[] = [];
  for (let j = 0; j < o.gh; j++) {
    let r = 0;
    for (let i = 0; i < o.gw; i++) if (o.coverage[j * o.gw + i] > o.threshold) r = Math.max(r, Math.abs(i + 0.5 - o.gw / 2));
    out.push(r);
  }
  return out;
}

interface ProfilePt {
  r: number;
  y: number;
  nr: number;
  ny: number;
}

function buildLathe(o: ImageMeshOptions): ParsedModel {
  const { gw, gh, hx, hy } = o;
  const seg = Math.max(8, o.segments ?? LATHE_SEGMENTS);
  const cellW = (2 * hx) / gw;
  const cellH = (2 * hy) / gh;
  const radii = latheRadii(o);
  const R = (j: number) => (radii[j] + 0.0) * cellW;
  const Y = (j: number) => (0.5 - j / gh) * 2 * hy;
  const m = new Mesh();
  const sideImage = o.sides === 'image' && !!o.side;
  const inset = cellW * (o.blocky ? 0.5 : 0.75);
  const uOfR = (r: number) => 0.5 + Math.max(0, r - inset) / (2 * hx);
  const vOfY = (y: number) => clamp01(0.5 - y / (2 * hy));

  /** Spin a polyline (top to bottom) around the vertical axis; the profile's normals are given per point. */
  const spin = (pts: ProfilePt[]): void => {
    const rings = pts.map((p) => {
      const ids: number[] = [];
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        ids.push(m.vert(Math.cos(a) * p.r, p.y, Math.sin(a) * p.r, Math.cos(a) * p.nr, p.ny, Math.sin(a) * p.nr, sideImage ? i / seg : uOfR(p.r), vOfY(p.y)));
      }
      return ids;
    });
    for (let k = 0; k + 1 < rings.length; k++) {
      for (let i = 0; i < seg; i++) {
        m.tri(2, rings[k][i], rings[k][i + 1], rings[k + 1][i + 1]);
        m.tri(2, rings[k][i], rings[k + 1][i + 1], rings[k + 1][i]);
      }
    }
  };
  /** Outward normal of a profile step going down. */
  const nrm = (r0: number, y0: number, r1: number, y1: number): [number, number] => {
    const dr = r1 - r0;
    const dy = y1 - y0;
    const l = Math.hypot(dr, dy) || 1;
    return [-dy / l, dr / l];
  };
  const pt = (r: number, y: number, n: [number, number]): ProfilePt => ({ r, y, nr: n[0], ny: n[1] });

  let j = 0;
  while (j < gh) {
    if (radii[j] <= 0) { j++; continue; }
    let e = j;
    while (e + 1 < gh && radii[e + 1] > 0) e++;
    const top = Y(j);
    const bottom = Y(e + 1);
    spin([pt(0, top, [0, 1]), pt(R(j), top, [0, 1])]);
    spin([pt(R(e), bottom, [0, -1]), pt(0, bottom, [0, -1])]);
    if (o.blocky) {
      for (let k = j; k <= e; k++) {
        spin([pt(R(k), Y(k), [1, 0]), pt(R(k), Y(k + 1), [1, 0])]);
        if (k < e) {
          const n = nrm(R(k), Y(k + 1), R(k + 1), Y(k + 1));
          spin([pt(R(k), Y(k + 1), n), pt(R(k + 1), Y(k + 1), n)]);
        }
      }
    } else {
      // rings at the row centres, joined row to row, with normals from the neighbouring rings
      const ys = [top, ...Array.from({ length: e - j + 1 }, (_, q) => Y(j + q) - cellH / 2), bottom];
      const rs = [R(j), ...Array.from({ length: e - j + 1 }, (_, q) => R(j + q)), R(e)];
      const body: ProfilePt[] = ys.map((y, q) => {
        const a = Math.max(0, q - 1);
        const b = Math.min(ys.length - 1, q + 1);
        return pt(rs[q], y, nrm(rs[a], ys[a], rs[b], ys[b]));
      });
      spin(body);
    }
    j = e + 1;
  }

  const wallMat = ((): ModelMaterial => {
    if (o.sides === 'colour') return mat(null, o.sideColor);
    if (o.sides === 'image') return o.side ? mat(tex(o.side)) : mat(null, o.sideColor);
    if (o.sides === 'darkened') return mat(tex(o.picture), [o.darken, o.darken, o.darken, 1]);
    return mat(tex(o.picture));
  })();
  return m.finish([wallMat, wallMat, wallMat]);
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Reading the picture
// ---------------------------------------------------------------------------------------------------------------------------------

/** The grid the mesh is built on: the picture's silhouette grid, but never more than IMAGE_MESH_MAX_CELLS cells on the long side. */
export function meshGrid(img: { width: number; height: number; cell?: number }, resolution: number): Grid {
  const full = gridFor(img, resolution);
  if (Math.max(full.gw, full.gh) <= IMAGE_MESH_MAX_CELLS) return full;
  return gridFor(img, IMAGE_MESH_MAX_CELLS);
}

/** One readback of a small grid: the picture's alpha (0..1) per cell, row 0 = top. */
export async function readCoverage(gpu: NodeGpu, img: ImageValue, grid: Grid, nearest: boolean): Promise<Float32Array> {
  const a = gpu.pass({
    label: 'image mesh coverage',
    size: { width: grid.gw, height: grid.gh },
    textures: { src: img },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let a = textureSampleLevel(src, ${nearest ? 'smpNearest' : 'smp'}, uv, 0.0).a;
  return vec4f(a, a, a, 1.0);
}`,
  });
  const bytes = await gpu.read(a, false);
  gpu.recycle(a);
  const out = new Float32Array(grid.gw * grid.gh);
  for (let i = 0; i < out.length; i++) out[i] = bytes[i * 4] / 255;
  return out;
}
