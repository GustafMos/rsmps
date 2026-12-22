/**
 * "Split into parts": cuts a loaded file's merged mesh back into the named pieces the loader recorded (`ParsedModel.split`), one mesh
 * per glTF mesh node or OBJ object. The pieces keep the positions of the whole model (each node's own transform is already in them) and
 * their own materials, so placing every piece with the whole model's matrix draws exactly the whole model.
 */
import { computeBounds, type ModelGroup, type ParsedModel } from './gen-model';

/** More pieces than this (each is one more draw) and the last part holds all the rest. */
export const MAX_SPLIT_PARTS = 256;

export interface SplitPart {
  name: string;
  mesh: ParsedModel;
}

/** Kept per loaded mesh: the same mesh objects come back every frame, so their GPU buffers and cache signatures are made once. */
const cache = new WeakMap<ParsedModel, SplitPart[]>();

/**
 * The pieces of `model` in file order. A piece without a name in the file is "Part N"; a file that is one unnamed piece is called
 * `fileName`. An empty list means the mesh cannot be split (it did not come from a file).
 */
export function splitParts(model: ParsedModel, fileName = ''): SplitPart[] {
  let parts = cache.get(model);
  if (!parts) cache.set(model, (parts = cut(model)));
  if (parts.length === 1 && !model.split?.names[0] && fileName) return [{ name: fileName, mesh: parts[0].mesh }];
  return parts;
}

function cut(model: ParsedModel): SplitPart[] {
  const split = model.split;
  if (!split) return [];
  const count = Math.min(split.names.length, MAX_SPLIT_PARTS);
  const nameOf = (i: number) => (i === MAX_SPLIT_PARTS - 1 && split.names.length > MAX_SPLIT_PARTS ? 'Other parts' : (split.names[i] ?? `Part ${i + 1}`));
  if (count <= 1) return [{ name: nameOf(0), mesh: model }];

  // the triangles of each piece, still grouped by material
  const tris: number[][] = Array.from({ length: count }, () => []);
  const groups: ModelGroup[][] = Array.from({ length: count }, () => []);
  for (const g of model.groups) {
    for (let t = g.start / 3; t < (g.start + g.count) / 3; t++) {
      const p = Math.min(split.triPart[t], count - 1);
      const last = groups[p][groups[p].length - 1];
      if (last && last.material === g.material) last.count += 3;
      else groups[p].push({ start: tris[p].length * 3, count: 3, material: g.material });
      tris[p].push(t);
    }
  }

  const newIndex = new Int32Array(model.vertexCount).fill(-1);
  return tris.map((list, p) => {
    const used: number[] = [];
    const indices = new Uint32Array(list.length * 3);
    list.forEach((t, i) => {
      for (let k = 0; k < 3; k++) {
        const v = model.indices[t * 3 + k];
        if (newIndex[v] < 0) newIndex[v] = used.push(v) - 1;
        indices[i * 3 + k] = newIndex[v];
      }
    });
    const n = used.length;
    const positions = new Float32Array(n * 3);
    const normals = new Float32Array(n * 3);
    const uvs = new Float32Array(n * 2);
    const colors = new Uint8Array(n * 4);
    used.forEach((v, i) => {
      for (let k = 0; k < 3; k++) {
        positions[i * 3 + k] = model.positions[v * 3 + k];
        normals[i * 3 + k] = model.normals[v * 3 + k];
      }
      for (let k = 0; k < 2; k++) uvs[i * 2 + k] = model.uvs[v * 2 + k];
      for (let k = 0; k < 4; k++) colors[i * 4 + k] = model.colors[v * 4 + k];
      newIndex[v] = -1; // a vertex two pieces share is copied into both
    });
    // only this piece's materials
    const materials = [...new Set(groups[p].map((g) => g.material))];
    const mesh: ParsedModel = {
      positions,
      normals,
      uvs,
      colors,
      indices,
      groups: groups[p].map((g) => ({ ...g, material: materials.indexOf(g.material) })),
      materials: materials.map((m) => model.materials[m]),
      bounds: computeBounds(positions),
      vertexCount: n,
      triangleCount: list.length,
      hasUVs: model.hasUVs,
      hasColors: model.hasColors,
      notes: [],
    };
    return { name: nameOf(p), mesh };
  });
}
