import { describe, expect, it } from 'vitest';
import { edgesOf, edgeKey, startMesh, subdivideFaces, type EditMesh, type Sel } from './mesh-edit';
import { MESH_OPS, MeshOpError, meshOp } from './mesh-tools';
import { checkMesh, isClosed, volume } from './mesh-tools.testing';

const SHAPES = ['cube', 'plane', 'cylinder', 'sphere', 'pair', 'open', 'split'] as const;
/** A start shape, or two cubes side by side (for the tools that need two pieces). */
const shape = (kind: (typeof SHAPES)[number]): EditMesh => {
  if (kind === 'open') return { v: startMesh('cube').v, f: startMesh('cube').f.slice(1) };
  if (kind === 'split') return subdivideFaces(startMesh('cube'), [0]).mesh;
  if (kind !== 'pair') return startMesh(kind);
  const a = startMesh('cube');
  return { v: [...a.v, ...a.v.map((x, i) => (i % 3 === 2 ? x + 2 : x))], f: [...a.f, ...a.f.map((f) => f.map((i) => i + 8))] };
};

/** A few different selections per kind, so each op gets something it can work on. */
function selections(m: EditMesh, needs: string): Sel[] {
  const edges = edgesOf(m).map(([a, b]) => edgeKey(a, b));
  const use = new Map<string, number>();
  for (const f of m.f) for (let i = 0; i < f.length; i++) {
    const k = edgeKey(f[i], f[(i + 1) % f.length]);
    use.set(k, (use.get(k) ?? 0) + 1);
  }
  const open = edges.filter((k) => use.get(k) === 1);
  const faces: Sel[] = [{ mode: 'face', ids: [0] }, { mode: 'face', ids: [0, 1] }];
  if (m.f.length === 12) faces.push({ mode: 'face', ids: [1, 6] }); // the two faces that look at each other
  const es: Sel[] = [{ mode: 'edge', ids: [edges[0]] }, { mode: 'edge', ids: m.f[0].map((a, i) => edgeKey(a, m.f[0][(i + 1) % m.f[0].length])) }];
  if (open.length) es.push({ mode: 'edge', ids: open });
  const pts: Sel[] = [{ mode: 'point', ids: m.f[0].slice(0, 2) }, { mode: 'point', ids: m.f[0] }];
  if (needs === 'faces') return faces;
  if (needs === 'edges') return es;
  if (needs === 'points') return pts;
  return [...faces, ...es, ...pts];
}

describe('every op in the table', () => {
  it('has a pro name, plain words and unique ids', () => {
    const ids = MESH_OPS.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const o of MESH_OPS) {
      expect(o.id).toMatch(/^[a-z0-9-]+$/);
      expect(o.label.length).toBeLessThanOrEqual(18);
      expect(o.label).not.toMatch(/[()]/);
      expect(o.aka.length).toBeGreaterThan(0);
      expect(o.summary).toMatch(/\.$/);
      expect(meshOp(o.id)).toBe(o);
    }
  });
  for (const op of MESH_OPS) {
    it(`${op.id}: keeps every start shape sound, or says why not`, () => {
      let worked = 0;
      for (const kind of SHAPES) {
        const m = shape(kind);
        const before = JSON.stringify(m);
        // flipping only some faces is meant to make them disagree with their neighbours, so it is checked on the whole shape
        for (const sel of op.id === 'flip' ? [{ mode: 'face', ids: [] } as Sel] : selections(m, op.needs)) {
          let r;
          try {
            r = op.run(m, sel, {});
          } catch (e) {
            expect(e, `${op.id} on ${kind}`).toBeInstanceOf(MeshOpError);
            continue;
          }
          worked++;
          expect(JSON.stringify(m), 'input untouched').toBe(before);
          checkMesh(r.mesh);
          if (isClosed(m) && op.id !== 'delete') {
            expect(isClosed(r.mesh), `${op.id} on ${kind} stays closed`).toBe(true);
            if (op.id !== 'flip') expect(volume(r.mesh), `${op.id} on ${kind} faces outward`).toBeGreaterThan(-1e-9); // merging can leave a shape flat
          }
        }
      }
      expect(worked, `${op.id} never worked`).toBeGreaterThan(0);
    });
    if (op.needs !== 'none') {
      it(`${op.id}: with nothing picked says what to pick`, () => {
        expect(() => op.run(startMesh('cube'), { mode: 'face', ids: [] }, {})).toThrow(MeshOpError);
      });
    }
  }
});

describe('the old tools as ops', () => {
  it('extrude pulls the face out by the amount', () => {
    const m = startMesh('cube');
    const top = m.f.findIndex((f) => f.every((i) => m.v[i * 3 + 1] > 0));
    const r = meshOp('extrude')!.run(m, { mode: 'face', ids: [top] }, { amount: 0.5 });
    expect(Math.max(...r.mesh.v.filter((_, i) => i % 3 === 1))).toBeCloseTo(1);
    expect(volume(r.mesh)).toBeCloseTo(1.5);
  });
});
