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
 * Depth sheets (`sheets`, the node's "Depth jumps: Cut" with a Depth map and Relief; extrude only, see `buildSheets`): the front face
 * follows the snapped depth of each cell, the back follows the front (or stays solid with Relief both sides), and the surface is cut
 * where neighbouring cells differ by more than the jump size, with walls front to back along the cut.
 *
 * Not in the mesh: Bevel, Displace map and the deform effects (they only exist in the ray-marched picture), and relief from a Depth map
 * unless `sheets` is given (the node's "Depth jumps: Join" keeps a flat mesh).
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
  /** Cut relief (see the file comment). Absent = the flat mesh. */
  sheets?: {
    /** Snapped depth per cell, 0..1 (`readCoverageAndSheets`). */
    depth: ArrayLike<number>;
    /** The depth map itself per cell, for a solid back. */
    raw: ArrayLike<number>;
    relief: number;
    reliefBoth: boolean;
    /** Neighbouring cells whose depth differs by more than this are not joined. */
    jump: number;
  };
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
  if (o.mode === 'lathe') return buildLathe(o);
  return o.sheets && o.sheets.relief !== 0 ? buildSheets(o) : buildExtrude(o);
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
// Depth sheets (cut relief)
// ---------------------------------------------------------------------------------------------------------------------------------

/** Growable vertex / triangle arrays, kept between builds: a video builds the mesh again every frame. */
class Buffers {
  pos = new Float32Array(3 * 4096);
  nrm = new Float32Array(3 * 4096);
  uv = new Float32Array(2 * 4096);
  n = 0;
  tris = [new Uint32Array(3 * 4096), new Uint32Array(3 * 4096), new Uint32Array(3 * 4096)];
  len = [0, 0, 0];

  reset(): void {
    this.n = 0;
    this.len[0] = this.len[1] = this.len[2] = 0;
  }

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): number {
    const i = this.n++;
    if (i * 3 >= this.pos.length) {
      const grow = (a: Float32Array) => { const b = new Float32Array(a.length * 2); b.set(a); return b; };
      this.pos = grow(this.pos);
      this.nrm = grow(this.nrm);
      this.uv = grow(this.uv);
    }
    const P = this.pos;
    const N = this.nrm;
    P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
    N[i * 3] = nx; N[i * 3 + 1] = ny; N[i * 3 + 2] = nz;
    this.uv[i * 2] = u; this.uv[i * 2 + 1] = v;
    return i;
  }

  /** A triangle in the given order (the callers know the winding); empty ones are dropped. */
  tri(g: number, a: number, b: number, c: number): void {
    const P = this.pos;
    const ux = P[b * 3] - P[a * 3];
    const uy = P[b * 3 + 1] - P[a * 3 + 1];
    const uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3];
    const vy = P[c * 3 + 1] - P[a * 3 + 1];
    const vz = P[c * 3 + 2] - P[a * 3 + 2];
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz < 1e-24) return;
    let list = this.tris[g];
    let l = this.len[g];
    if (l + 3 > list.length) {
      const next = new Uint32Array(list.length * 2);
      next.set(list);
      list = this.tris[g] = next;
    }
    list[l++] = a; list[l++] = b; list[l++] = c;
    this.len[g] = l;
  }

  /** Two triangles of a face that is known to have an area: (a, b, c) and (a, c, d). */
  quad(g: number, a: number, b: number, c: number, d: number): void {
    let list = this.tris[g];
    let l = this.len[g];
    if (l + 6 > list.length) {
      const next = new Uint32Array(list.length * 2);
      next.set(list);
      list = this.tris[g] = next;
    }
    list[l++] = a; list[l++] = b; list[l++] = c;
    list[l++] = a; list[l++] = c; list[l++] = d;
    this.len[g] = l;
  }

  finish(materials: ModelMaterial[]): ParsedModel {
    const vertexCount = this.n;
    const positions = this.pos.slice(0, vertexCount * 3);
    const indices = new Uint32Array(this.len[0] + this.len[1] + this.len[2]);
    const groups: ParsedModel['groups'] = [];
    let start = 0;
    for (let material = 0; material < 3; material++) {
      const count = this.len[material];
      if (!count) continue;
      indices.set(this.tris[material].subarray(0, count), start);
      groups.push({ start, count, material });
      start += count;
    }
    return {
      positions,
      normals: this.nrm.slice(0, vertexCount * 3),
      uvs: this.uv.slice(0, vertexCount * 2),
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

let BUFFERS: Buffers | null = null;

/**
 * The mesh of cut relief. The cells are padded by one empty ring, `k = (j + 1) * PW + i + 1`. Two neighbouring filled cells are JOINED
 * when their depths differ by no more than the jump size.
 *  - Smooth edge style: marching squares on the cell centres. In each square the centres fall into joined pieces and the case runs once
 *    per piece, with the other centres treated as empty; a crossing against another piece lies half way, one against an empty centre
 *    where the alpha says. A vertex has the depth of its piece's centre, so no vertex lies between two sheets.
 *  - Blocky edge style: a quad per cell; a corner height is the average of the joined cells round that corner; walls on every edge
 *    to an empty or unjoined cell.
 * All polygons are walked top left, top right, bottom right, bottom left, so the winding is known without testing it.
 */
function buildSheets(o: ImageMeshOptions): ParsedModel {
  const { gw, gh, hx, hy, threshold } = o;
  const sh = o.sheets!;
  const { relief, reliefBoth, jump } = sh;
  const hd = Math.max(0.005, o.depth) / 2;
  const PW = gw + 2;
  const count = PW * (gh + 2);
  const W = 2 * hx;
  const H = 2 * hy;
  const cw = W / gw;
  const ch = H / gh;
  const mirrorBack = o.backFace === 'mirrored' || !!o.back;
  const sideWrap = o.sides === 'image' && !!o.side;

  const cov = new Float32Array(count);
  const d = new Float32Array(count);
  const raw = new Float32Array(count);
  const inside = new Uint8Array(count);
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const k = (j + 1) * PW + i + 1;
      const c = j * gw + i;
      cov[k] = o.coverage[c];
      d[k] = sh.depth[c];
      raw[k] = sh.raw[c];
      inside[k] = o.coverage[c] > threshold ? 1 : 0;
    }
  }
  const joined = (a: number, b: number): boolean => inside[a] === 1 && inside[b] === 1 && Math.abs(d[a] - d[b]) <= jump;

  // the front face normal of every filled cell, from the slope to its joined neighbours (one side only at a cut or an edge)
  const slope = (a: Float32Array, k: number, lo: number, hi: number): number => {
    const l = joined(k, lo);
    const h = joined(k, hi);
    return l && h ? (a[hi] - a[lo]) * 0.5 : h ? a[hi] - a[k] : l ? a[k] - a[lo] : 0;
  };
  const fn = new Float32Array(count * 3);
  const bn = new Float32Array(count * 3);
  const setNormal = (out: Float32Array, k: number, x: number, y: number, z: number) => {
    const l = Math.sqrt(x * x + y * y + z * z);
    out[k * 3] = x / l; out[k * 3 + 1] = y / l; out[k * 3 + 2] = z / l;
  };
  for (let k = PW; k < count - PW; k++) {
    if (!inside[k]) continue;
    const gx = (relief * slope(d, k, k - 1, k + 1)) / cw;
    const gy = (relief * slope(d, k, k + PW, k - PW)) / ch;
    setNormal(fn, k, -gx, -gy, -1);
    if (reliefBoth) setNormal(bn, k, (-relief * slope(raw, k, k - 1, k + 1)) / cw, (-relief * slope(raw, k, k + PW, k - PW)) / ch, 1);
    else setNormal(bn, k, gx, gy, 1);
  }

  const m = (BUFFERS ??= new Buffers());
  m.reset();
  const uOf = (x: number) => clamp01(x / W + 0.5);
  const uBack = (x: number) => clamp01(mirrorBack ? 0.5 - x / W : x / W + 0.5);
  const vOf = (y: number) => clamp01(0.5 - y / H);
  const front = (x: number, y: number, z: number, k: number) => m.vert(x, y, z, fn[k * 3], fn[k * 3 + 1], fn[k * 3 + 2], uOf(x), vOf(y));
  const back = (x: number, y: number, z: number, k: number) => m.vert(x, y, z, bn[k * 3], bn[k * 3 + 1], bn[k * 3 + 2], uBack(x), vOf(y));
  const zFront = (depth: number) => -(hd + relief * depth);
  const zBack = (depth: number, rawDepth: number) => (reliefBoth ? hd + relief * rawDepth : hd - relief * depth);
  const PX = (i: number) => ((i + 0.5) / gw - 0.5) * W;
  const PY = (j: number) => (0.5 - (j + 0.5) / gh) * H;
  /** The Side image wraps once round the outline; a quad over the seam is flattened to one column. */
  const wrapU = (x: number, y: number) => (Math.atan2(y, x) / (Math.PI * 2) + 1) % 1;

  const level = (k: number): boolean => fn[k * 3] === 0 && fn[k * 3 + 1] === 0;

  if (o.blocky) blockySheets();
  else smoothSheets();
  return m.finish(extrudeMaterials(o));

  function smoothSheets(): void {
    // vertex caches: one per cell centre, and two per lattice edge (which end of the edge the crossing belongs to)
    const centreF = new Int32Array(count).fill(-1);
    const centreB = new Int32Array(count).fill(-1);
    // edge id = 2 * first cell + (0 horizontal, 1 vertical); slot = 2 * edge id + end
    const crossF = new Int32Array(count * 4).fill(-1);
    const crossB = new Int32Array(count * 4).fill(-1);
    const wall = new Int32Array(count * 4).fill(-1);
    const smoothWalls: number[] = [];

    const step = [0, 1, PW + 1, PW]; // square corners TL, TR, BR, BL from the top left cell
    const corner = new Int32Array(4);
    const piece = new Int32Array(4);
    // the polygon of one piece: face vertex ids, and for crossings their place and the cell they belong to (0 slot = a centre)
    const pf = new Int32Array(8);
    const pb = new Int32Array(8);
    const ps = new Int32Array(8); // crossing slot, -1 for a centre
    const px = new Float64Array(8);
    const py = new Float64Array(8);
    const pzf = new Float64Array(8);
    const pzb = new Float64Array(8);
    const pk = new Int32Array(8); // the cell (own end)
    const po = new Int32Array(8); // the other end
    let n = 0;

    /** The front vertex of a cell centre (made with its back one on first use). */
    const vertexAt = (k: number): number => {
      if (centreF[k] < 0) {
        const i = (k % PW) - 1;
        const j = ((k / PW) | 0) - 1;
        centreF[k] = front(PX(i), PY(j), zFront(d[k]), k);
        centreB[k] = back(PX(i), PY(j), zBack(d[k], raw[k]), k);
      }
      return centreF[k];
    };
    const centre = (k: number) => {
      pf[n] = vertexAt(k);
      pb[n] = centreB[k];
      ps[n] = -1;
      n++;
    };
    /** The crossing on the lattice edge between cells a and b that belongs to a's piece. */
    const cross = (a: number, b: number) => {
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      const slot = 2 * (2 * lo + (hi - lo === 1 ? 0 : 1)) + (a === lo ? 0 : 1);
      const f0 = cov[lo];
      const f1 = cov[hi];
      const t = inside[lo] && inside[hi] ? 0.5 : f1 === f0 ? 0.5 : Math.min(1, Math.max(0, (threshold - f0) / (f1 - f0)));
      const x0 = PX((lo % PW) - 1);
      const y0 = PY(((lo / PW) | 0) - 1);
      const x = x0 + (PX((hi % PW) - 1) - x0) * t;
      const y = y0 + (PY(((hi / PW) | 0) - 1) - y0) * t;
      const zf = zFront(d[a]);
      const zb = zBack(d[a], inside[b] ? (raw[a] + raw[b]) * 0.5 : raw[a]);
      if (crossF[slot] < 0) {
        crossF[slot] = front(x, y, zf, a);
        crossB[slot] = back(x, y, zb, a);
      }
      pf[n] = crossF[slot];
      pb[n] = crossB[slot];
      ps[n] = slot;
      px[n] = x; py[n] = y; pzf[n] = zf; pzb[n] = zb;
      pk[n] = a;
      po[n] = b;
      n++;
    };

    /** The two wall vertices (front, back) under a crossing: the picture just inside its own piece. */
    const wallVerts = (q: number): number => {
      const slot = ps[q];
      const a = pk[q];
      const b = po[q];
      if (!sideWrap && wall[slot] >= 0) return wall[slot];
      const x = px[q];
      const y = py[q];
      let nx = 0;
      let ny = 0;
      let u: number;
      let v: number;
      if (inside[b]) {
        // against another sheet: one cell further into the own one, past the soft edge of the picture
        const further = 2 * a - b;
        const c = joined(a, further) ? further : a;
        u = (((c % PW) - 1) + 0.5) / gw;
        v = (((c / PW) | 0) - 0.5) / gh;
      } else {
        // against nothing: the slope of the coverage, as the flat mesh
        const gx = (cov[a + 1] - cov[a - 1] + cov[b + 1] - cov[b - 1]) * 0.25;
        const gy = (cov[a - PW] - cov[a + PW] + cov[b - PW] - cov[b + PW]) * 0.25;
        let len = Math.sqrt(gx * gx + gy * gy);
        if (len > 1e-6) { nx = -gx / len; ny = -gy / len; }
        else {
          len = Math.abs(b - a) === 1 ? b - a : 0;
          nx = len;
          ny = len ? 0 : b > a ? -1 : 1;
        }
        u = clamp01(x / W + 0.5 - (nx * 0.75) / gw);
        v = clamp01(0.5 - y / H + (ny * 0.75) / gh);
      }
      const uu = sideWrap ? wrapU(x, y) : u;
      const i0 = m.vert(x, y, pzf[q], nx, ny, 0, uu, sideWrap ? 0 : v);
      m.vert(x, y, pzb[q], nx, ny, 0, uu, sideWrap ? 1 : v);
      wall[slot] = i0;
      if (inside[b]) smoothWalls.push(i0);
      return i0;
    };

    /** A wall from crossing q to crossing r (the piece is on the right of that direction). */
    const wallQuad = (q: number, r: number): void => {
      const dx = px[r] - px[q];
      const dy = py[r] - py[q];
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len < 1e-9) return;
      const a = wallVerts(q);
      const b = wallVerts(r);
      // a wall along a cut takes its normals from the line it follows (summed over the pieces of the line, evened out at the end)
      const N = m.nrm;
      for (let e = 0; e < 2; e++) {
        const at = e ? b : a;
        if (inside[po[e ? r : q]]) {
          for (let s = 0; s < 2; s++) { N[(at + s) * 3] -= dy / len; N[(at + s) * 3 + 1] += dx / len; }
        }
      }
      if (sideWrap && Math.abs(m.uv[b * 2] - m.uv[a * 2]) > 0.5) m.uv[b * 2] = m.uv[b * 2 + 2] = m.uv[a * 2];
      m.tri(2, a, b, b + 1);
      m.tri(2, a, b + 1, a + 1);
    };

    const emit = (): void => {
      for (let i = 1; i < n - 1; i++) {
        m.tri(0, pf[0], pf[i + 1], pf[i]);
        m.tri(1, pb[0], pb[i], pb[i + 1]);
      }
      for (let q = 0; q < n; q++) {
        const r = q + 1 === n ? 0 : q + 1;
        if (ps[q] >= 0 && ps[r] >= 0) wallQuad(q, r);
      }
    };

    for (let j = 0; j <= gh; j++) {
      // a run of flat full squares is one rectangle: its first and last top left cell
      let runFrom = -1;
      let runTo = -1;
      const flush = () => {
        if (runFrom < 0) return;
        n = 0;
        centre(runFrom); centre(runTo + 1); centre(runTo + PW + 1); centre(runFrom + PW);
        emit();
        runFrom = -1;
      };
      for (let i = 0; i <= gw; i++) {
        const k = j * PW + i;
        let filled = 0;
        for (let c = 0; c < 4; c++) {
          corner[c] = k + step[c];
          piece[c] = inside[corner[c]] ? c : -1;
          filled += inside[corner[c]];
        }
        if (filled === 0) { flush(); continue; }
        if (
          filled === 4 && d[k] === d[k + 1] && d[k] === d[k + PW] && d[k] === d[k + PW + 1] &&
          level(k) && level(k + 1) && level(k + PW) && level(k + PW + 1) &&
          (!reliefBoth || (raw[k] === raw[k + 1] && raw[k] === raw[k + PW] && raw[k] === raw[k + PW + 1]))
        ) {
          if (runFrom >= 0 && d[runFrom] === d[k] && (!reliefBoth || raw[runFrom] === raw[k])) runTo = k;
          else { flush(); runFrom = runTo = k; }
          continue;
        }
        flush();
        // most squares: four filled, joined centres = two triangles a face, nothing to group and no walls
        if (filled === 4 && joined(k, k + 1) && joined(k + 1, k + PW + 1) && joined(k + PW + 1, k + PW) && joined(k + PW, k)) {
          const a = vertexAt(k);
          const b = vertexAt(k + 1);
          const c = vertexAt(k + PW + 1);
          const e = vertexAt(k + PW);
          m.quad(0, a, e, c, b);
          m.quad(1, centreB[k], centreB[k + 1], centreB[k + PW + 1], centreB[k + PW]);
          continue;
        }
        // pieces: join neighbours of the square; a diagonal only when the two other corners are empty (as marching squares does)
        for (let c = 0; c < 6; c++) {
          const a = c < 4 ? c : c - 4;
          const b = c < 4 ? (c + 1) & 3 : c - 2;
          if (c >= 4 && (inside[corner[(a + 1) & 3]] || inside[corner[(a + 3) & 3]])) continue;
          if (!joined(corner[a], corner[b]) || piece[a] === piece[b]) continue;
          const from = piece[b];
          const to = piece[a];
          for (let e = 0; e < 4; e++) if (piece[e] === from) piece[e] = to;
        }
        for (let id = 0; id < 4; id++) {
          if (piece[0] !== id && piece[1] !== id && piece[2] !== id && piece[3] !== id) continue;
          n = 0;
          for (let c = 0; c < 4; c++) {
            const next = (c + 1) & 3;
            const mine = piece[c] === id;
            const nextMine = piece[next] === id;
            const a = corner[c];
            const b = corner[next];
            if (mine) centre(a);
            if (mine !== nextMine) {
              if (mine) cross(a, b);
              else cross(b, a);
            } else if (mine && !joined(a, b)) {
              // joined round the other side of the square only: the edge itself is still cut
              cross(a, b);
              cross(b, a);
            }
          }
          emit();
        }
      }
      flush();
    }
    for (const at of smoothWalls) {
      for (let s = at; s < at + 2; s++) {
        const x = m.nrm[s * 3];
        const y = m.nrm[s * 3 + 1];
        const l = Math.sqrt(x * x + y * y) || 1;
        m.nrm[s * 3] = x / l;
        m.nrm[s * 3 + 1] = y / l;
      }
    }
  }

  function blockySheets(): void {
    // Lattice point p = (j * (gw + 1) + i) is the top left corner of cell (i, j). Its four cells: 0 above left, 1 above right,
    // 2 below right, 3 below left. Joined ones among them share a height and one vertex.
    const LW = gw + 1;
    const points = LW * (gh + 1);
    const group = new Int8Array(points * 4).fill(-1); // [4p + q] = the quarter that leads q's group
    const height = new Float32Array(points * 4);
    const vf = new Int32Array(points * 4).fill(-1);
    const vb = new Int32Array(points * 4).fill(-1);
    const cell = new Int32Array(4);
    for (let j = 0; j <= gh; j++) {
      for (let i = 0; i <= gw; i++) {
        const p = j * LW + i;
        cell[0] = j * PW + i; cell[1] = cell[0] + 1; cell[2] = cell[1] + PW; cell[3] = cell[0] + PW;
        for (let q = 0; q < 4; q++) group[p * 4 + q] = inside[cell[q]] ? q : -1;
        for (let a = 0; a < 4; a++) {
          const b = (a + 1) & 3;
          if (!joined(cell[a], cell[b]) || group[p * 4 + a] === group[p * 4 + b]) continue;
          const from = group[p * 4 + b];
          const to = group[p * 4 + a];
          for (let q = 0; q < 4; q++) if (group[p * 4 + q] === from) group[p * 4 + q] = to;
        }
        for (let id = 0; id < 4; id++) {
          let sum = 0;
          let n = 0;
          for (let q = 0; q < 4; q++) if (group[p * 4 + q] === id) { sum += d[cell[q]]; n++; }
          if (n) height[p * 4 + id] = sum / n;
        }
      }
    }
    const X = (i: number) => (i / gw - 0.5) * W;
    const Y = (j: number) => (0.5 - j / gh) * H;
    /** The slot (4p + leader) of corner c (0 TL, 1 TR, 2 BR, 3 BL) of cell (i, j). */
    const slotOf = (i: number, j: number, c: number): number => {
      const p = (j + (c >> 1)) * LW + i + (c === 1 || c === 2 ? 1 : 0);
      // seen from the lattice point, this cell is the opposite quarter
      return p * 4 + group[p * 4 + ((c + 2) & 3)];
    };
    const rawAt = (p: number): number => {
      const i = p % LW;
      const k = ((p / LW) | 0) * PW + i;
      let sum = 0;
      let n = 0;
      if (inside[k]) { sum += raw[k]; n++; }
      if (inside[k + 1]) { sum += raw[k + 1]; n++; }
      if (inside[k + PW]) { sum += raw[k + PW]; n++; }
      if (inside[k + PW + 1]) { sum += raw[k + PW + 1]; n++; }
      return n ? sum / n : 0;
    };
    /** Mean normal of the cells of a corner group, into `out` (3 numbers). */
    const nf = new Float32Array(3);
    const nb = new Float32Array(3);
    const groupNormal = (slot: number, from: Float32Array, out: Float32Array): Float32Array => {
      const p = slot >> 2;
      const tl = ((p / LW) | 0) * PW + (p % LW);
      let x = 0;
      let y = 0;
      let z = 0;
      for (let q = 0; q < 4; q++) {
        if (group[p * 4 + q] !== (slot & 3)) continue;
        const k = tl + (q === 0 ? 0 : q === 1 ? 1 : q === 2 ? PW + 1 : PW);
        x += from[k * 3]; y += from[k * 3 + 1]; z += from[k * 3 + 2];
      }
      const l = Math.sqrt(x * x + y * y + z * z) || 1;
      out[0] = x / l; out[1] = y / l; out[2] = z / l;
      return out;
    };
    const vertex = (slot: number): void => {
      if (vf[slot] >= 0) return;
      const p = slot >> 2;
      const x = X(p % LW);
      const y = Y((p / LW) | 0);
      const a = groupNormal(slot, fn, nf);
      const b = groupNormal(slot, bn, nb);
      vf[slot] = m.vert(x, y, zFront(height[slot]), a[0], a[1], a[2], uOf(x), vOf(y));
      vb[slot] = m.vert(x, y, zBack(height[slot], reliefBoth ? rawAt(p) : 0), b[0], b[1], b[2], uBack(x), vOf(y));
    };
    /** The height of cell (i, j) when its four corners agree, else NaN. */
    const flatAt = (i: number, j: number): number => {
      const h = height[slotOf(i, j, 0)];
      for (let c = 0; c < 4; c++) {
        const slot = slotOf(i, j, c);
        if (height[slot] !== h) return NaN;
        const a = groupNormal(slot, fn, nf);
        if (a[0] !== 0 || a[1] !== 0) return NaN;
      }
      if (reliefBoth) {
        const p = slotOf(i, j, 0) >> 2;
        const r = rawAt(p);
        if (rawAt(p + 1) !== r || rawAt(p + LW) !== r || rawAt(p + LW + 1) !== r) return NaN;
      }
      return h;
    };
    const quad = new Int32Array(4);
    // the wall on side c of a cell runs from corner c to corner c + 1
    const sideStep = [-PW, 1, PW, -1];
    const nx = [0, 1, 0, -1];
    const ny = [1, 0, -1, 0];
    for (let j = 0; j < gh; j++) {
      for (let i = 0; i < gw; i++) {
        const k = (j + 1) * PW + i + 1;
        if (!inside[k]) continue;
        let e = i;
        const flat = flatAt(i, j);
        if (flat === flat && !reliefBoth) while (e + 1 < gw && inside[k + e + 1 - i] && flatAt(e + 1, j) === flat) e++;
        for (let c = 0; c < 4; c++) {
          quad[c] = slotOf(c === 1 || c === 2 ? e : i, j, c);
          vertex(quad[c]);
        }
        m.tri(0, vf[quad[0]], vf[quad[2]], vf[quad[1]]);
        m.tri(0, vf[quad[0]], vf[quad[3]], vf[quad[2]]);
        m.tri(1, vb[quad[0]], vb[quad[1]], vb[quad[2]]);
        m.tri(1, vb[quad[0]], vb[quad[2]], vb[quad[3]]);
        // walls of every cell of the run
        for (let cx = i; cx <= e; cx++) {
          const kk = k + cx - i;
          const u = (cx + 0.5) / gw;
          const v = (j + 0.5) / gh;
          for (let c = 0; c < 4; c++) {
            if (joined(kk, kk + sideStep[c])) continue;
            const a = slotOf(cx, j, c);
            const b = slotOf(cx, j, (c + 1) & 3);
            vertex(a);
            vertex(b);
            const pa = m.pos;
            const ax = pa[vf[a] * 3], ay = pa[vf[a] * 3 + 1], az = pa[vf[a] * 3 + 2], azb = pa[vb[a] * 3 + 2];
            const bx = pa[vf[b] * 3], by = pa[vf[b] * 3 + 1], bz = pa[vf[b] * 3 + 2], bzb = pa[vb[b] * 3 + 2];
            let ua = u;
            let ub = u;
            if (sideWrap) {
              ua = wrapU(ax, ay);
              ub = wrapU(bx, by);
              if (Math.abs(ub - ua) > 0.5) ub = ua;
            }
            const af = m.vert(ax, ay, az, nx[c], ny[c], 0, ua, sideWrap ? 0 : v);
            const bf = m.vert(bx, by, bz, nx[c], ny[c], 0, ub, sideWrap ? 0 : v);
            const bk = m.vert(bx, by, bzb, nx[c], ny[c], 0, ub, sideWrap ? 1 : v);
            const ak = m.vert(ax, ay, azb, nx[c], ny[c], 0, ua, sideWrap ? 1 : v);
            m.tri(2, af, bf, bk);
            m.tri(2, af, bk, ak);
          }
        }
        i = e;
      }
    }
  }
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
