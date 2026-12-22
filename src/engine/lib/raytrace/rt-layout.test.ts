import { describe, it, expect } from 'vitest';
import * as L from './rt-layout';

/** Size and member offsets of a WGSL struct, by the WGSL alignment rules (f32/u32/i32, vecN of them, other structs). */
function layout(src: string, name: string): { size: number; align: number; off: Record<string, number> } {
  const m = new RegExp(`struct ${name} \\{([^}]*)\\}`).exec(src);
  if (!m) throw new Error(name);
  let off = 0, maxA = 4;
  const out: Record<string, number> = {};
  for (const f of m[1].split(/[,\n]/).map((s) => s.trim()).filter(Boolean)) {
    const [fn, ty] = f.split(':').map((s) => s.trim());
    let size: number, align: number;
    const v = /^vec(\d)<\w+>$/.exec(ty);
    if (v) { const n = +v[1]; size = n * 4; align = n === 2 ? 8 : 16; }
    else if (/^(f32|u32|i32)$/.test(ty)) { size = 4; align = 4; }
    else { const s = layout(src, ty); size = s.size; align = s.align; }
    off = Math.ceil(off / align) * align;
    out[fn] = off;
    off += size;
    maxA = Math.max(maxA, align);
  }
  return { size: Math.ceil(off / maxA) * maxA, align: maxA, off: out };
}

describe('rt-layout', () => {
  it('record sizes are multiples of 16', () => {
    for (const n of [L.RT_NODE_BYTES, L.RT_TRI_BYTES, L.RT_ATTR_BYTES, L.RT_INST_BYTES, L.RT_MAT_BYTES, L.RT_ACCUM_BYTES]) expect(n % 16).toBe(0);
  });
  it('WGSL structs match the TS sizes and offsets', () => {
    const s = L.RT_WGSL_STRUCTS;
    expect(layout(s, 'RtNode').size).toBe(L.RT_NODE_BYTES);
    expect(layout(s, 'RtTri').size).toBe(L.RT_TRI_BYTES);
    expect(layout(s, 'RtAttr').size).toBe(L.RT_ATTR_BYTES);
    expect(layout(s, 'RtCorner').size).toBe(L.RT_ATTR_CORNER_BYTES);
    expect(layout(s, 'RtInst').size).toBe(L.RT_INST_BYTES);
    expect(layout(s, 'RtMat').size).toBe(L.RT_MAT_BYTES);
    const n = layout(s, 'RtNode').off;
    expect([n.lo, n.a, n.hi, n.b]).toEqual([L.RT_NODE.loX, L.RT_NODE.a, L.RT_NODE.hiX, L.RT_NODE.b]);
    const t = layout(s, 'RtTri').off;
    expect([t.p0, t.mat, t.p1, t.src, t.p2]).toEqual([L.RT_TRI.p0, L.RT_TRI.mat, L.RT_TRI.p1, L.RT_TRI.src, L.RT_TRI.p2]);
    const c = layout(s, 'RtCorner').off;
    expect([c.uv, c.n, c.c]).toEqual([L.RT_ATTR_CORNER.uv, L.RT_ATTR_CORNER.normal, L.RT_ATTR_CORNER.color]);
    const i = layout(s, 'RtInst').off;
    expect([i.m0, i.w0, i.nodeOffset, i.triOffset, i.matBase, i.flags, i.tint]).toEqual([L.RT_INST.toMesh, L.RT_INST.toScene, L.RT_INST.nodeOffset, L.RT_INST.triOffset, L.RT_INST.matBase, L.RT_INST.flags, L.RT_INST.tint]);
    const m = layout(s, 'RtMat').off;
    expect([m.color, m.emission, m.params, m.kind, m.map, m.flags, m.mapNormal, m.uv, m.second, m.rim, m.mapRough, m.mapEmission]).toEqual([L.RT_MAT.color, L.RT_MAT.emission, L.RT_MAT.params, L.RT_MAT.kind, L.RT_MAT.map, L.RT_MAT.flags, L.RT_MAT.mapNormal, L.RT_MAT.uv, L.RT_MAT.second, L.RT_MAT.rim, L.RT_MAT.mapRough, L.RT_MAT.mapEmission]);
    expect(m.ph0).toBe(L.RT_MAT.phys);
    expect(L.RT_MAT_BYTES).toBe(288);
  });
  it('step 2 F: eight storage buffers, instance bits are distinct, the WGSL knows them', () => {
    expect(L.RT_STORAGE_BUFFERS).toBe(8);
    expect(L.RT_INST_HIDDEN).toBe(128);
    expect(L.RT_INST_CATCHER).toBe(256);
    const bits = [L.RT_INST_DOUBLE_SIDED, L.RT_INST_FLAT, L.RT_INST_UNLIT, L.RT_INST_CUTOUT, L.RT_INST_HAS_UV, L.RT_INST_HAS_VERTEX_COLOR, L.RT_INST_FLIP, L.RT_INST_HIDDEN, L.RT_INST_CATCHER];
    expect(new Set(bits).size).toBe(bits.length);
    expect(L.RT_WGSL_CONSTS).toContain('RT_INST_CATCHER: u32 = 256u');
    expect(L.RT_WGSL_CONSTS).toContain('RT_INST_HIDDEN: u32 = 128u');
  });
  it('step 3 H: the gas uniform (RtVols) has the agreed size and the offsets of one RtVol', () => {
    const v = layout(L.RT_WGSL_VOL_STRUCTS, 'RtVol');
    expect(v.size).toBe(L.RT_VOL_BYTES);
    expect(v.off).toEqual({ lo: 0, hi: 16, dims: 32, smoke: 48, k: 64, fA: 80, fB: 96, fC: 112, fD: 128 });
    expect(L.RT_VOLS_BYTES).toBe(16 + 4 * 144 + 48 * 32);
    expect(L.RT_VOLS_BYTES).toBe(2128);
    expect(L.RT_WGSL_VOL_STRUCTS).toContain('array<RtVol, 4>');
    expect(L.RT_WGSL_VOL_STRUCTS).toContain('array<vec4<f32>, 96>');
    expect([L.RT_MAX_VOLUMES, L.RT_MAX_VOL_SCATTER, L.RT_MAX_SPARKS]).toEqual([4, 4, 48]);
  });
  it('normal and colour packing round-trip', () => {
    for (const v of [[0, 0, 1], [0, 0, -1], [0.6, -0.8, 0], [-0.3, 0.4, -0.866], [1, 0, 0]]) {
      const l = Math.hypot(v[0], v[1], v[2]);
      const r = L.rtUnpackNormal(L.rtPackNormal(v[0] / l, v[1] / l, v[2] / l));
      for (let k = 0; k < 3; k++) expect(r[k]).toBeCloseTo(v[k] / l, 2);
    }
    expect(L.rtUnpackColor(L.rtPackColor(1, 0.5, 0, 1))[1]).toBeCloseTo(0.5, 2);
  });
});
