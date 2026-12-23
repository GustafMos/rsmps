/** `rsmps model save <project> --out <file.glb>`: the 3D of a project as a file with its look. */
import { writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { Registry } from '../engine/define';
import { Engine } from '../engine/engine';
import { Gpu, createHeadlessDevice } from '../engine/gpu/gpu';
import { GROUP_TYPE, groupData, PATH_SEP } from '../engine/group';
import { partsToGlb } from '../engine/lib/model-glb';
import { builtInFigureNotes, materialNamer, modelPartsOf, modelPorts, modelSizeOf, movingPartsOf, ownSizeOf, partImages, remembered, SCENE_TYPE } from '../engine/lib/model-save';
import { loadBooleans } from '../engine/lib/recipe';
import type { GraphDoc, ModelPart, NodeInstance } from '../engine/types';
import { one, parseArgs, numberOpt } from './args';
import { NodeHost } from './host';
import { createRegistry } from './nodes';
import { assignInputs, inputFlags, loadGraph, nodeFiles } from './prepare';

const USAGE = 'Usage: rsmps model save <project.rsmps.json> --out <file.glb> [--input <node>=<file>] [--node <label or id>] [--time <s>] [--still] [--scale <metres per unit>] [--own-size]';

/** Every node with its id path, groups' insides included. */
function allNodes(nodes: readonly NodeInstance[], prefix = ''): { id: string; node: NodeInstance }[] {
  return nodes.flatMap((node) => [{ id: prefix + node.id, node }, ...(node.type === GROUP_TYPE ? allNodes(groupData(node).nodes, prefix + node.id + PATH_SEP) : [])]);
}

/** The node to save: the one named, else the 3D Scene, else the only node with a 3D Model output. */
export function pickModelNode(graph: GraphDoc, registry: Registry, ref: string | undefined): string {
  const nodes = allNodes(graph.nodes);
  const list = (found: { id: string; node: NodeInstance }[]) => found.map((n) => `  ${n.node.label ? `${n.node.label} (${n.id})` : `${n.id} (${registry.get(n.node.type)?.title ?? n.node.type})`}`).join('\n');
  const models = nodes.filter((n) => n.node.type === SCENE_TYPE || modelPorts(graph, registry, n.id).length);
  if (ref !== undefined) {
    const byId = nodes.find((n) => n.id === ref);
    if (byId) return byId.id;
    const byLabel = models.filter((n) => (n.node.label ?? '').toLowerCase() === ref.toLowerCase());
    if (byLabel.length === 1) return byLabel[0].id;
    throw new Error(`${byLabel.length ? `Several nodes are called "${ref}"; use the id` : `No node with 3D is called "${ref}"`}:\n${list(byLabel.length ? byLabel : models)}`);
  }
  const live = models.filter((n) => !n.node.bypass);
  const scenes = live.filter((n) => n.node.type === SCENE_TYPE);
  const found = scenes.length ? scenes : live;
  if (found.length === 1) return found[0].id;
  if (!found.length) throw new Error('This project has no 3D to save.');
  throw new Error(`Say which one to save with --node:\n${list(found)}`);
}

export async function cmdModelSave(argv: string[]): Promise<number> {
  const p = parseArgs(argv, { out: { value: true, alias: 'o' }, input: { value: true, repeat: true }, node: { value: true }, time: { value: true }, still: {}, scale: { value: true }, 'own-size': {} });
  const out = one(p, 'out');
  if (p.positionals.length !== 1 || !out) throw new Error(USAGE);
  const seconds = numberOpt(p, 'time', 0) ?? 0;
  // what moves is saved too, unless one moment is asked for
  const moves = !p.flags.has('still') && one(p, 'time') === undefined;
  // a given --scale wins over what the project says about its unit
  const scale = numberOpt(p, 'scale', 1e-9);
  const ownSize = p.flags.has('own-size');
  if (ownSize && scale !== undefined) throw new Error('Use --own-size or --scale, not both.');
  const registry = createRegistry();
  const { graph, assigned } = assignInputs(loadGraph(p.positionals[0]), registry, { positional: [], targeted: inputFlags(p.values.get('input')) });
  for (const a of assigned) if (a.skipped.length) console.log(`- ${a.node} cannot take ${a.skipped.map((f) => basename(f)).join(', ')}: skipped.`);
  const id = pickModelNode(graph, registry, one(p, 'node'));

  const gpu = new Gpu(
    await createHeadlessDevice().catch(() => {
      throw new Error('This computer has no usable graphics (WebGPU), which saving 3D needs.');
    }),
  );
  await loadBooleans();
  const host = new NodeHost(gpu, { sequenceFps: graph.project.fps });
  const engine = new Engine(gpu, registry, host);
  const kept: GPUTexture[] = [];
  try {
    for (const file of nodeFiles(graph.nodes, registry)) await host.register(file);
    let varies = false;
    const at = (when: number) => async (node: string, port: string) => {
      const res = await engine.evaluate({ graph, node, port, seconds: when, item: 0, itemCount: 1, proxy: 1, quality: 'preview' });
      varies ||= !!res.varies;
      return res;
    };
    const evaluate = remembered(at(seconds));
    // the next one worked out must not take these pictures' place
    const keep = (found: ModelPart[]) => {
      for (const image of partImages(found)) {
        gpu.retain(image.texture);
        kept.push(image.texture);
      }
    };
    const first = await modelPartsOf(evaluate, graph, registry, id, keep);
    const size = ownSize ? await ownSizeOf(evaluate, graph, registry, id, first) : scale === undefined ? await modelSizeOf(evaluate, graph, registry, id) : null;
    const sampled = moves && varies ? await movingPartsOf(at, graph, registry, id, first, { keep }) : null;
    const parts = sampled?.parts ?? first;
    gpu.begin('save glb');
    try {
      const made = await partsToGlb(gpu.facade(), parts, {
        ...(size ? { root: size.root } : { scale }),
        name: graph.name,
        materialName: materialNamer(graph, registry),
        ...(sampled ? { motion: sampled.motion } : {}),
        decode: async (data) => {
          // (only here: the installed command has no sharp, and needs it for nothing else in this file)
          const { default: sharp } = await import('sharp');
          const { data: raw, info } = await sharp(Buffer.from(data)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
          return gpu.facade().upload(new Uint8Array(raw), info.width, info.height, 1);
        },
      });
      writeFileSync(out, made.glb);
      const bytes = made.glb.length < 1024 * 1024 ? `${Math.ceil(made.glb.length / 1024)} KB` : `${(made.glb.length / (1024 * 1024)).toFixed(1)} MB`;
      console.log(`Saved ${out}: ${made.parts} part${made.parts === 1 ? '' : 's'}, ${made.triangles.toLocaleString('en-US')} triangles, ${bytes}.`);
      if (sampled?.motion) console.log(`Movement: ${Math.round(sampled.motion.times.at(-1)! * 100) / 100} s, ${sampled.motion.times.length} keys.`);
      if (ownSize) console.log("The size and origin are the loaded file's own.");
      if (size && !size.metres) console.log('The size is in scene units, not metres: no unit is set (--scale <metres per unit> sets it).');
      for (const note of new Set([...builtInFigureNotes(graph, parts), ...(size?.notes ?? []), ...(sampled?.notes ?? []), ...made.notes])) console.log(`- ${note}`);
    } finally {
      gpu.end();
    }
    return 0;
  } finally {
    for (const t of kept) gpu.release(t);
    engine.clear();
    host.dropCaches();
    host.close();
  }
}
