import { describe, it, expect } from 'vitest';
import type { MaterialValue, ModelPart } from '../../types';
import type { ParsedModel } from '../gen-model';
import { DEFAULT_MATERIAL } from '../gen-model';
import { RT_INST_BYTES as RT_INST_BYTES_, RT_INST, RT_INST_CATCHER, RT_INST_HIDDEN, RT_MAT_BYTES, RT_MAT_MATTE, RT_MATF_DOUBLE_SIDED, RT_MAT, RT_NO_MAP, RT_MATF_PLANAR, RT_MATF_TRIPLANAR, RT_MATF_ABSORB, RT_MAT_GLASS, RT_MAT_PBR, RT_MAT_SOFT, RT_MAX_TEXTURE_LAYERS, rtTextureSize, rtU32 } from './rt-layout';
import { LIQUID_LOOKS } from '../liquid/render';
import { withPictureColor } from '../gen-material';
import { liquidSurface } from './rt-liquid';
import { packMesh, packScene, rtForgetLive, rtRole, rtLiveCount, rtUnsupported, traceCpu } from './rt-scene';

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

/** Random triangle soup inside the unit cube. */
function soup(seed: number, n: number, extra: Partial<ParsedModel> = {}): ParsedModel {
  const r = rng(seed);
  const positions = new Float32Array(n * 9);
  const indices = new Uint32Array(n * 3);
  for (let t = 0; t < n; t++) {
    const cx = r() * 2 - 1, cy = r() * 2 - 1, cz = r() * 2 - 1;
    for (let c = 0; c < 3; c++) {
      positions[t * 9 + c * 3] = cx + (r() - 0.5) * 0.15;
      positions[t * 9 + c * 3 + 1] = cy + (r() - 0.5) * 0.15;
      positions[t * 9 + c * 3 + 2] = cz + (r() - 0.5) * 0.15;
      indices[t * 3 + c] = t * 3 + c;
    }
  }
  const normals = new Float32Array(n * 9);
  for (let i = 0; i < n * 3; i++) normals[i * 3 + 1] = 1;
  return {
    positions, normals, uvs: new Float32Array(n * 6), colors: new Uint8Array(n * 12).fill(255), indices,
    groups: [], materials: [{ ...DEFAULT_MATERIAL }],
    bounds: { min: [-1, -1, -1], max: [1, 1, 1] }, vertexCount: n * 3, triangleCount: n, hasUVs: false, hasColors: false, notes: [],
    ...extra,
  };
}

function matrix(seed: number, scale: number, tx: number, ty: number, tz: number): number[] {
  const r = rng(seed);
  const a = r() * 6.28, b = r() * 6.28;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  // rotation Y(a) * X(b), scaled
  return [
    ca * scale, 0, -sa * scale, 0,
    sa * sb * scale, cb * scale, ca * sb * scale, 0,
    sa * cb * scale, -sb * scale, ca * cb * scale, 0,
    tx, ty, tz, 1,
  ];
}

/** A small seeded drop of particles as a Liquid 3D part carries it. */
function drop(look = LIQUID_LOOKS.water, n = 200, seed = 5): NonNullable<ModelPart['liquid']> {
  const r = rng(seed);
  const p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { p[i * 3] = (r() - 0.5) * 0.6; p[i * 3 + 1] = (r() - 0.5) * 0.6; p[i * 3 + 2] = (r() - 0.5) * 0.6; }
  return { positions: p, spacing: 0.1, look, box: { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] } };
}

const part = (mesh: ParsedModel, m: number[], extra: Partial<ModelPart> = {}): ModelPart => ({ mesh, matrix: m, ...extra });

describe('rt-scene', () => {
  it('traceCpu equals brute force on 500 seeded rays (turned and scaled parts)', () => {
    const meshes = [soup(1, 700), soup(2, 700), soup(3, 600)];
    const parts = [
      part(meshes[0], matrix(10, 1, 0, 0, 0)),
      part(meshes[1], matrix(11, 0.6, 1.5, 0.3, -0.5)),
      part(meshes[2], matrix(12, 1.7, -2, 0.5, 1)),
      part(meshes[0], matrix(13, 0.5, 0.2, 1.8, 0.4)), // same mesh again
    ];
    const pk = packScene(parts);
    expect(pk.instCount).toBe(4);
    expect(pk.meshes.length).toBe(3);
    const r = rng(99);
    let hits = 0;
    for (let i = 0; i < 500; i++) {
      const o = [(r() - 0.5) * 8, (r() - 0.5) * 8, (r() - 0.5) * 8];
      const tgt = [(r() - 0.5) * 3, (r() - 0.5) * 3, (r() - 0.5) * 3];
      const d = [tgt[0] - o[0], tgt[1] - o[1], tgt[2] - o[2]];
      const got = traceCpu(pk, o, d);
      // brute force in scene space from the packed triangles and the toScene matrices
      let bt = Infinity;
      for (let ii = 0; ii < pk.instCount; ii++) {
        const io = ii * 32;
        const iu = rtU32(pk.insts);
        const T = (x: number, y: number, z: number) => [0, 1, 2].map((rr) => pk.insts[io + RT_INST.toScene / 4 + rr * 4] * x + pk.insts[io + RT_INST.toScene / 4 + rr * 4 + 1] * y + pk.insts[io + RT_INST.toScene / 4 + rr * 4 + 2] * z + pk.insts[io + RT_INST.toScene / 4 + rr * 4 + 3]);
        const tri0 = iu[io + RT_INST.triOffset / 4];
        const mr = pk.meshes.find((m) => m.triOffset === tri0)!;
        for (let s = 0; s < mr.triCount; s++) {
          const to = (tri0 + s) * 12;
          const a = T(pk.tris[to], pk.tris[to + 1], pk.tris[to + 2]), b = T(pk.tris[to + 4], pk.tris[to + 5], pk.tris[to + 6]), c = T(pk.tris[to + 8], pk.tris[to + 9], pk.tris[to + 10]);
          const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
          const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
          const det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
          if (Math.abs(det) < 1e-12) continue;
          const f = 1 / det, sv = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
          const u = f * (sv[0] * h[0] + sv[1] * h[1] + sv[2] * h[2]);
          if (u < 0 || u > 1) continue;
          const q = [sv[1] * e1[2] - sv[2] * e1[1], sv[2] * e1[0] - sv[0] * e1[2], sv[0] * e1[1] - sv[1] * e1[0]];
          const v = f * (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]);
          if (v < 0 || u + v > 1) continue;
          const t = f * (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]);
          if (t > 0 && t < bt) bt = t;
        }
      }
      if (bt === Infinity) expect(got).toBeNull();
      else {
        hits++;
        expect(got).not.toBeNull();
        expect(Math.abs(got!.t - bt)).toBeLessThan(2e-3 * Math.max(1, bt));
      }
    }
    expect(hits).toBeGreaterThan(30);
  });

  it('packing twice gives equal bytes and the same key', () => {
    const m = soup(5, 300);
    const parts = [part(m, matrix(1, 1, 0, 0, 0)), part(soup(6, 200), matrix(2, 2, 1, 1, 1), { shading: 'flat', tint: { mode: 'tint', color: [1, 0.5, 0.2, 1] } })];
    const a = packScene(parts), b = packScene(parts);
    expect(a.key).toBe(b.key);
    for (const k of ['nodes', 'tris', 'attrs', 'insts', 'mats'] as const) expect(Buffer.from(a[k].buffer).equals(Buffer.from(b[k].buffer))).toBe(true);
    const moved = packScene([part(m, matrix(1, 1, 0.5, 0, 0)), parts[1]]);
    expect(moved.key).not.toBe(a.key);
    // the mesh trees are shared: moving a part changes no mesh bytes
    expect(Buffer.from(moved.tris.buffer).equals(Buffer.from(a.tris.buffer))).toBe(true);
  });

  it('skips untraceable parts, applies Material and tint', () => {
    const m = soup(7, 50);
    const mat = { kind: 'material', model: 'pbr', flags: { clay: false, triplanar: false, emission: true, rim: false, sky: false, envAmbient: false }, base: [1, 1, 1], a: [0.3, 0.9, 0.5, 1], b: [1, 0.5, 0.25, 4], c: [0, 0, 0, 0], d: [0, 0, 0, 0], e: [0, 0, 0, 0], f: [0, 0, 0, 0], skyTop: [0, 0, 0], skyHorizon: [0, 0, 0], skyBottom: [0, 0, 0], maps: { colorMap: null, normalMap: null, roughnessMap: null, emissionMap: null, matcap: null, environment: null, background: null } } as unknown as ModelPart['material'];
    const parts = [part({ ...soup(9, 1), triangleCount: 0, indices: new Uint32Array(0) }, matrix(1, 1, 0, 0, 0)), part(m, matrix(2, 1, 1, 0, 0), { material: mat }), part({ ...soup(8, 1), triangleCount: 0, indices: new Uint32Array(0) }, matrix(3, 1, 0, 0, 0))];
    const pk = packScene(parts);
    expect([...pk.partInst]).toEqual([-1, 0, -1]);
    expect(pk.matCount).toBe(1);
    const iu = rtU32(pk.mats);
    expect(iu[RT_MAT.kind / 4]).toBe(RT_MAT_PBR);
    expect(pk.mats[RT_MAT.params / 4]).toBeCloseTo(0.3);
    expect(pk.mats[RT_MAT.params / 4 + 1]).toBeCloseTo(0.9);
    expect(pk.mats[RT_MAT.emission / 4 + 3]).toBeCloseTo(4);
    expect(iu[RT_MAT.map / 4]).toBe(RT_NO_MAP);
  });

  it('packs every new Material field: soft, glass, rim, picture scale, normal strength and the three extra pictures', () => {
    const img = () => ({ texture: {} }) as never;
    const base = { kind: 'material', flags: { clay: false, triplanar: false, emission: true, rim: true, sky: false, envAmbient: false }, base: [1, 1, 1], a: [0.5, 0, 0, 1], b: [1, 1, 1, 2], c: [1, 0.5, 0, 0.8], d: [0.25, 0.1, -0.2, 0], e: [0.7, 0, 0, 0], f: [4, 0.12, 1.5, 0], skyTop: [0, 0, 0], skyHorizon: [0, 0, 0], skyBottom: [0, 0, 0], maps: { colorMap: null, normalMap: img(), roughnessMap: img(), emissionMap: img(), matcap: null, environment: null, background: null } };
    const m = soup(9, 20);
    const soft = packScene([part(m, matrix(1, 1, 0, 0, 0), { material: { ...base, model: 'soft' } as never })]);
    const su = rtU32(soft.mats);
    expect(su[RT_MAT.kind / 4]).toBe(RT_MAT_SOFT);
    expect([soft.mats[RT_MAT.uv / 4], soft.mats[RT_MAT.uv / 4 + 1], soft.mats[RT_MAT.uv / 4 + 2], soft.mats[RT_MAT.uv / 4 + 3]]).toEqual([0.25, expect.closeTo(0.1, 5), expect.closeTo(-0.2, 5), 1.5]);
    expect(soft.mats[RT_MAT.second / 4]).toBeCloseTo(1, 5); // c.r = 1 -> linear 1
    expect(soft.mats[RT_MAT.second / 4 + 3]).toBeCloseTo(0.7, 5);
    expect(soft.mats[RT_MAT.rim / 4]).toBeCloseTo(0.8, 5); // c.r (1) x strength 0.8
    expect(soft.mats[RT_MAT.rim / 4 + 3]).toBe(4);
    const layers = [su[RT_MAT.mapNormal / 4], su[RT_MAT.mapRough / 4], su[RT_MAT.mapEmission / 4]];
    expect(layers.every((l) => l !== RT_NO_MAP)).toBe(true);
    expect(new Set(layers).size).toBe(3);
    expect(soft.textures.length).toBe(3);
    const glass = packScene([part(m, matrix(1, 1, 0, 0, 0), { material: { ...base, model: 'glass', flags: { ...base.flags, rim: false } } as never })]);
    expect(rtU32(glass.mats)[RT_MAT.kind / 4]).toBe(RT_MAT_GLASS);
    expect(glass.mats[RT_MAT.second / 4 + 3]).toBeCloseTo(1.45, 5);
    expect(glass.mats[RT_MAT.rim / 4 + 3]).toBe(0);
    const clear = packScene([part(m, matrix(1, 1, 0, 0, 0), { material: { ...base, model: 'glass', f: [3, 0, 1, 0] } as never })]);
    expect(clear.mats[RT_MAT.second / 4 + 3]).toBe(1);
    const huge = packScene([part(m, matrix(1, 1, 0, 0, 0), { material: { ...base, model: 'glass', f: [3, 0.6, 1, 0] } as never })]);
    expect(huge.mats[RT_MAT.second / 4 + 3]).toBe(2);
    const wire = packScene([part(m, matrix(1, 1, 0, 0, 0), { material: { ...base, model: 'matcap' } as never })]);
    expect(wire.mats[RT_MAT.rim / 4]).toBe(0);
    // a file material keeps the mesh's own UVs: scale 0.5, no offset, no extra pictures
    const file = packScene([part(m, matrix(1, 1, 0, 0, 0))]);
    expect(file.mats[RT_MAT.uv / 4]).toBe(0.5);
    expect(rtU32(file.mats)[RT_MAT.mapNormal / 4]).toBe(RT_NO_MAP);
  });

  it('a mesh without UVs is projected from the three axes (triplanar Material) or from the front, as raster does', () => {
    const m = soup(9, 20);
    const mat = (tri: boolean) => ({ kind: 'material', model: 'lambert', flags: { clay: false, triplanar: tri, emission: false, rim: false, sky: false, envAmbient: false }, base: [1, 1, 1], a: [1, 0, 0, 1], b: [0, 0, 0, 0], c: [0, 0, 0, 0], d: [0.5, 0, 0, 0], e: [0, 0, 0, 0], f: [0, 0, 0, 1], skyTop: [0, 0, 0], skyHorizon: [0, 0, 0], skyBottom: [0, 0, 0], maps: { colorMap: null, normalMap: null, roughnessMap: null, emissionMap: null, matcap: null, environment: null, background: null } }) as never;
    expect(rtU32(packScene([part(m, matrix(1, 1, 0, 0, 0), { material: mat(true) })]).mats)[RT_MAT.flags / 4] & RT_MATF_TRIPLANAR).toBe(RT_MATF_TRIPLANAR);
    expect(rtU32(packScene([part(m, matrix(1, 1, 0, 0, 0), { material: mat(false) })]).mats)[RT_MAT.flags / 4] & RT_MATF_PLANAR).toBe(RT_MATF_PLANAR);
  });

  it('live meshes are keyed by liveKey and repacked when the object changes', () => {
    const a = soup(1, 20, { liveKey: 'char/body' }), b = soup(2, 20, { liveKey: 'char/body' });
    const pa = packMesh(a)!;
    expect(packMesh(a)).toBe(pa);
    const pb = packMesh(b)!;
    expect(pb).not.toBe(pa);
    expect(pb.key).toBe(pa.key);
    expect(pb.hash).not.toBe(pa.hash);
  });

  it('rtUnsupported names the first thing it cannot trace', () => {
    const m = soup(1, 10);
    const ok = [part(m, matrix(1, 1, 0, 0, 0))];
    expect(rtUnsupported(ok, {}, { projection: 'perspective' })).toBeNull();
    expect(rtUnsupported(ok, {}, { projection: 'orthographic' })).toBeNull();
    expect(rtUnsupported(ok, {}, { projection: 'fisheye' })).toMatch(/camera/);
    expect(rtUnsupported(ok, { cel: true }, null)).toMatch(/Cel shading/);
    // Ground shadow and a part that catches light and shadows are traced now (step 2 F)
    expect(rtUnsupported(ok, { groundShadow: true }, null)).toBeNull();
    expect(rtUnsupported([part(m, matrix(1, 1, 0, 0, 0), { catcher: true })], {}, null)).toBeNull();
    // a liquid is traced now (step 3 J): never a reason, and its mesh is counted only when it is already built
    expect(rtUnsupported([part(m, matrix(1, 1, 0, 0, 0), { liquid: drop() })], {}, null)).toBeNull();
    // smoke, fire, fog, Toon, Hologram, Matcap and Wire are drawn on top the normal way (step 2 G): never a reason
    expect(rtUnsupported([part(m, matrix(1, 1, 0, 0, 0), { volume: { fog: {} as never } })], {}, null)).toBeNull();
    expect(rtUnsupported([part(m, matrix(1, 1, 0, 0, 0), { volume: { gas: {} as never } })], {}, null)).toBeNull();
    for (const model of ['toon', 'hologram', 'matcap', 'wire']) {
      expect(rtUnsupported([part(m, matrix(1, 1, 0, 0, 0), { material: { model, maps: {} } as never })], {}, null)).toBeNull();
    }
    // every reason that is left, once each
    const reasons = [
      rtUnsupported(ok, {}, { projection: 'fisheye' }),
      rtUnsupported(ok, { cel: true }, null),
      rtUnsupported([part({ ...m, triangleCount: 2_000_001 }, matrix(1, 1, 0, 0, 0))], {}, null),
    ];
    expect(new Set(reasons).size).toBe(3);
    expect(reasons.every((r) => typeof r === 'string')).toBe(true);
    // the triangles of smoke and overlay parts do not count
    expect(rtUnsupported([part({ ...m, triangleCount: 2_000_001 }, matrix(1, 1, 0, 0, 0), { volume: { fog: {} as never } })], {}, null)).toBeNull();
    expect(rtUnsupported([part({ ...m, triangleCount: 2_000_001 }, matrix(1, 1, 0, 0, 0))], {}, null)).toMatch(/triangles/);
  });

  it('more pictures than the array holds: the smallest parts go without, bumps before colours', () => {
    const m = soup(1, 10);
    const map = (k: string, size: number) => part(m, matrix(size, size, 0, 0, 0), { material: { model: 'lambert', base: [1, 1, 1], a: [1, 0, 0, 1], b: [0, 0, 0, 0], c: [0, 0, 0, 0], d: [0.5, 0, 0, 0], e: [0, 0, 0, 0], f: [0, 0, 0, 1], flags: {}, maps: { [k]: { texture: {} } } } as never });
    const parts = [...Array.from({ length: RT_MAX_TEXTURE_LAYERS }, (_, i) => map('colorMap', 1 + i)), map('normalMap', 1000), map('colorMap', 0.1)];
    expect(rtUnsupported(parts, {}, null)).toBeNull();
    const pk = packScene(parts);
    expect(pk.textures).toHaveLength(RT_MAX_TEXTURE_LAYERS);
    expect(pk.dropped).toBe(2);
    expect(rtTextureSize(48)).toBe(1024);
    expect(rtTextureSize(49)).toBe(512);
    expect(rtTextureSize(RT_MAX_TEXTURE_LAYERS)).toBe(256);
  });

  it('rtRole: who draws each look', () => {
    const m = soup(1, 10);
    const role = (extra: object) => rtRole(part(m, matrix(1, 1, 0, 0, 0), extra as never));
    expect(role({})).toBe('traced');
    for (const model of ['lambert', 'soft', 'pbr', 'glass', 'emissive', 'plastic', 'metal', 'clay']) expect(role({ material: { model } })).toBe('traced');
    expect(role({ material: { model: 'toon' } })).toBe('standIn');
    expect(role({ material: { model: 'matcap' } })).toBe('standIn');
    expect(role({ material: { model: 'hologram' } })).toBe('over');
    expect(role({ material: { model: 'wire' } })).toBe('over');
    expect(role({ volume: { gas: {} } })).toBe('volume');
    expect(role({ volume: { fog: {} } })).toBe('volume');
    expect(role({ liquid: {} })).toBe('liquid');
  });

  it('a liquid part packs to one instance with its surface: water is absorbing glass, lava a glowing glossy surface', () => {
    const empty = soup(1, 1, { triangleCount: 0, vertexCount: 0, positions: new Float32Array(0), indices: new Uint32Array(0), normals: new Float32Array(0) });
    const mv = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1];
    const w = drop(LIQUID_LOOKS.water);
    const pw = packScene([part(empty, mv, { liquid: w })]);
    expect(pw.instCount).toBe(1);
    expect(pw.partInst[0]).toBe(0);
    expect(pw.meshes[0].triCount).toBe(liquidSurface(w.positions, w.spacing).triangleCount);
    const mu = rtU32(pw.mats);
    expect(mu[RT_MAT.kind / 4]).toBe(RT_MAT_GLASS);
    expect(mu[RT_MAT.flags / 4] & RT_MATF_ABSORB).toBe(RT_MATF_ABSORB);
    expect(mu[RT_MAT.flags / 4] & RT_MATF_DOUBLE_SIDED).toBe(0);
    expect(pw.mats[23]).toBeCloseTo(1.33, 5);
    expect(pw.mats[8]).toBeCloseTo(0.02, 5);
    // absorption: red is soaked up most (deep water is blue), all above 0
    expect(pw.mats[20]).toBeGreaterThan(pw.mats[22]);
    expect(pw.mats[22]).toBeGreaterThan(0);
    // the move is the whole placement
    expect(Array.from(pw.insts.subarray(12, 16))).toEqual([1, 0, 0, 1]);
    const lv = drop(LIQUID_LOOKS.lava);
    const pl = packScene([part(empty, mv, { liquid: lv })]);
    const lu = rtU32(pl.mats);
    expect(lu[RT_MAT.kind / 4]).toBe(RT_MAT_PBR);
    expect(lu[RT_MAT.flags / 4] & RT_MATF_ABSORB).toBe(0);
    expect(pl.mats[7]).toBeCloseTo(2, 5); // glow 1 x 2
    expect(pl.mats[0]).toBeGreaterThan(pl.mats[2]); // orange
    const hon = packScene([part(empty, mv, { liquid: drop(LIQUID_LOOKS.honey) })]);
    expect(hon.mats[7]).toBe(0);
    expect(hon.mats[8]).toBeGreaterThanOrEqual(0.05);
    // no particles: nothing to trace
    expect(packScene([part(empty, mv, { liquid: { ...w, positions: new Float32Array(0) } })]).instCount).toBe(0);
  });

  it('a stand-in (Toon) is packed hidden from the camera; a Hologram is not packed at all', () => {
    const m = soup(1, 10);
    const toon = packScene([part(m, matrix(1, 1, 0, 0, 0), { material: { model: 'toon', base: [1, 1, 1], a: [1, 0, 0, 1], b: [0, 0, 0, 0], c: [0, 0, 0, 0], d: [0.5, 0, 0, 0], e: [0, 0, 0, 0], f: [0, 0, 0, 1], flags: {}, maps: {} } as never })]);
    expect(rtU32(toon.insts)[RT_INST.flags / 4] & RT_INST_HIDDEN).toBe(RT_INST_HIDDEN);
    expect(rtU32(toon.mats)[RT_MAT.kind / 4]).toBe(RT_MAT_MATTE);
    expect(packScene([part(m, matrix(1, 1, 0, 0, 0), { material: { model: 'hologram' } as never })]).instCount).toBe(0);
  });

  it('counts the pictures of file materials too, decoded or not, and a changed colour map is a new picture', () => {
    const m = soup(1, 10, { materials: Array.from({ length: RT_MAX_TEXTURE_LAYERS + 1 }, (_, i) => ({ ...DEFAULT_MATERIAL, texture: { data: new ArrayBuffer(i + 1), mime: 'image/png' } })) });
    expect(packScene([part(m, matrix(1, 1, 0, 0, 0))]).dropped).toBe(1);
    const few = soup(2, 10, { materials: [{ ...DEFAULT_MATERIAL, texture: { data: new ArrayBuffer(1), mime: 'image/png' } }] });
    expect(rtUnsupported([part(few, matrix(1, 1, 0, 0, 0))], {}, null)).toBeNull();
  });

  it('measures the depth of the trees and keeps it on the scene', () => {
    expect(packScene([part(soup(3, 1), matrix(1, 1, 0, 0, 0))]).maxDepth).toBe(1);
    const pk = packScene([part(soup(4, 3000), matrix(1, 1, 0, 0, 0))]);
    expect(pk.maxDepth).toBeGreaterThan(5);
    expect(pk.maxDepth).toBeLessThan(40);
  });

  it('a second packing with the same meshes reuses tris and attrs (the same arrays)', () => {
    const a = soup(5, 300), b = soup(6, 300);
    const one = packScene([part(a, matrix(1, 1, 0, 0, 0)), part(b, matrix(2, 1, 1, 0, 0))]);
    const two = packScene([part(a, matrix(1, 1, 0.5, 0, 0)), part(b, matrix(2, 1, 1, 0, 0))], {}, one);
    expect(two.tris).toBe(one.tris);
    expect(two.attrs).toBe(one.attrs);
    expect(two.key).not.toBe(one.key);
    const three = packScene([part(a, matrix(1, 1, 0, 0, 0))], {}, one);
    expect(three.tris).not.toBe(one.tris);
    // the reused scene still traces like a fresh one
    const fresh = packScene([part(a, matrix(1, 1, 0.5, 0, 0)), part(b, matrix(2, 1, 1, 0, 0))]);
    expect(Buffer.from(two.nodes.buffer).equals(Buffer.from(fresh.nodes.buffer))).toBe(true);
    expect(two.key).toBe(fresh.key);
  });

  it('rtForgetLive drops live meshes that are not kept', () => {
    const before = rtLiveCount();
    packMesh(soup(1, 5, { liveKey: 'forget/a' }));
    packMesh(soup(2, 5, { liveKey: 'forget/b' }));
    expect(rtLiveCount()).toBe(before + 2);
    rtForgetLive(new Set(['forget/a']));
    expect(rtLiveCount()).toBe(1);
  });

  it('1,000,000 triangles pack under the byte budget; build times', () => {
    const t0 = performance.now();
    packScene([part(soup(21, 100_000), matrix(1, 1, 0, 0, 0))]);
    const ms100k = performance.now() - t0;
    const t1 = performance.now();
    const pk = packScene([part(soup(22, 1_000_000), matrix(1, 1, 0, 0, 0))]);
    const ms1m = performance.now() - t1;
    console.log(`rt-scene build: 100k tris ${ms100k.toFixed(0)} ms, 1M tris ${ms1m.toFixed(0)} ms`);
    const MiB = 1024 * 1024;
    expect(pk.tris.byteLength).toBe(48_000_000);
    expect(pk.attrs.byteLength).toBe(48_000_000);
    expect(pk.nodes.byteLength).toBeLessThan(40 * MiB);
    for (const k of ['nodes', 'tris', 'attrs'] as const) expect(pk[k].byteLength).toBeLessThan(128 * MiB);
    expect(pk.tris.byteLength + pk.attrs.byteLength + pk.nodes.byteLength).toBeLessThan(135 * MiB);
  }, 120_000);

  it('a catcher part is packed as a catcher: flag, strength 1, two-sided; a plain part is not', () => {
    const m = soup(11, 20);
    const pk = packScene([part(m, matrix(1, 1, 0, 0, 0)), part(m, matrix(2, 1, 1, 0, 0), { catcher: true })]);
    expect(pk.partInst[0]).toBeGreaterThanOrEqual(0);
    expect(pk.partInst[1]).toBeGreaterThanOrEqual(0);
    expect(pk.instCount).toBe(2);
    const iu = rtU32(pk.insts);
    const flagsOf = (part: number) => iu[pk.partInst[part] * (RT_INST_BYTES_ / 4) + RT_INST.flags / 4];
    const tintOf = (part: number) => pk.insts[pk.partInst[part] * (RT_INST_BYTES_ / 4) + RT_INST.tint / 4 + 3];
    expect(flagsOf(0) & RT_INST_CATCHER).toBe(0);
    expect(flagsOf(1) & RT_INST_CATCHER).toBe(RT_INST_CATCHER);
    expect(tintOf(1)).toBe(1);
    expect(rtU32(pk.mats)[RT_MAT.flags / 4 + RT_MAT_BYTES / 4] & RT_MATF_DOUBLE_SIDED).toBeTruthy();
  });

  it('Ground shadow: one more catcher, a flat square of half side 6 x radius, at the height, under the centre, with the strength; the scene box ignores it', () => {
    const m = soup(12, 20);
    const parts = [part(m, matrix(1, 1, 0, 0, 0))];
    const plain = packScene(parts);
    const g = packScene(parts, { ground: { y: -1.5, center: [2, 0.3, -1], radius: 1.25, strength: 0.4 } });
    expect(g.instCount).toBe(2);
    expect([...g.partInst]).toEqual([g.partInst[0]]);
    expect(g.key).not.toBe(plain.key);
    expect(g.bounds).toEqual(plain.bounds);
    const iu = rtU32(g.insts);
    const ground = [0, 1].find((i) => (iu[i * (RT_INST_BYTES_ / 4) + RT_INST.flags / 4] & RT_INST_CATCHER) !== 0)!;
    const o = ground * (RT_INST_BYTES_ / 4);
    expect(g.insts[o + RT_INST.tint / 4 + 3]).toBeCloseTo(0.4);
    // mesh -> scene: x scale 6 x 1.25, translation (2, -1.5, -1)
    const w = o + RT_INST.toScene / 4;
    expect(g.insts[w]).toBeCloseTo(7.5);
    expect(g.insts[w + 3]).toBeCloseTo(2);
    expect(g.insts[w + 7]).toBeCloseTo(-1.5);
    expect(g.insts[w + 10]).toBeCloseTo(7.5);
    expect(g.insts[w + 11]).toBeCloseTo(-1);
    // the same ground packs to the same bytes, and a ray from above meets the square at the floor height far from the model
    expect(packScene(parts, { ground: { y: -1.5, center: [2, 0.3, -1], radius: 1.25, strength: 0.4 } }).key).toBe(g.key);
    const hit = traceCpu(g, [8, 5, -1], [0, -1, 0]);
    expect(hit && 5 - hit.t * 1).toBeCloseTo(-1.5, 3);
  });
});

describe('rt-scene: a Material under an override colour', () => {
  const red = withPictureColor(null, { texture: {} } as never)!;
  const material = (maps: object = {}) => ({ ...red, pictureOnly: false, base: [1, 0, 0], maps: { ...red.maps, colorMap: null, ...maps } }) as unknown as MaterialValue;
  const white = { mode: 'override' as const, color: [1, 1, 1, 1] as [number, number, number, number] };
  const mesh = soup(21, 20, { materials: [{ ...DEFAULT_MATERIAL, baseColor: [0, 1, 0, 1] }] });
  const rec = (extra: Partial<ModelPart>) => packScene([part(mesh, matrix(1, 1, 0, 0, 0), extra)]);

  it('keeps the Material colour (the override replaces the file colour only)', () => {
    const p = rec({ material: material(), tint: white });
    expect(Array.from(p.mats.slice(0, 4))).toEqual([1, 0, 0, 1]);
  });

  it('keeps the Material colour map', () => {
    const picture = { texture: {} } as never;
    const p = rec({ material: material({ colorMap: picture }), tint: white });
    expect(rtU32(p.mats)[13]).not.toBe(RT_NO_MAP);
    expect(p.textures).toHaveLength(1);
  });

  it('without a Material the override colour is the colour', () => {
    const p = rec({ tint: { mode: 'override', color: [0, 0, 1, 0.5] } });
    expect(Array.from(p.mats.slice(0, 4))).toEqual([0, 0, 1, 0.5]);
  });
});
