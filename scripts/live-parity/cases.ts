/** The pictures the parity run draws twice: once with WebGPU (reference), once through the WebGL2 live device. */
import type { Registry } from '../../src/engine/define';
import type { GraphDoc, NodeInstance, TextSpec } from '../../src/engine/types';

export interface Case {
  name: string;
  graph: GraphDoc;
  output: string;
  seconds: number;
  /** Allowed mean difference in steps of 1/255 (default 1). */
  allow?: number;
  note?: string;
}

/** A stand-in for text rasterising, the same on both sides (the headless renderer has no canvas): a block per letter. */
export function blockText(spec: TextSpec): { data: Uint8ClampedArray; width: number; height: number } {
  const s = Math.max(4, Math.round(spec.sizePx));
  const width = Math.min(2000, Math.round(s * 0.6 * Math.max(1, spec.text.length)) + 8);
  const height = Math.round(s * 1.2) + 8;
  const data = new Uint8ClampedArray(width * height * 4);
  [...spec.text].forEach((ch, i) => {
    const x0 = Math.round(4 + i * s * 0.6);
    const top = 4 + (ch.charCodeAt(0) % 5) * Math.round(s * 0.08);
    for (let y = top; y < height - 4; y++)
      for (let x = x0; x < Math.min(width, x0 + Math.round(s * 0.45)); x++) data.fill(255, (y * width + x) * 4, (y * width + x) * 4 + 4);
  });
  return { data, width, height };
}

export function cases(pic: string, pic2: string, alpha: string): Case[] {
  type N = [id: string, type: string, params?: Record<string, unknown>];
  const make = (name: string, nodes: N[], wires: string[], output: string, extra: Partial<Case> & { high?: boolean } = {}): Case => {
    const list: NodeInstance[] = nodes.map(([id, type, params]) => ({ id, type, x: 0, y: 0, params: params ?? {} }));
    const edges = wires.map((w, i) => {
      const [from, to] = w.split('>');
      const [fn, fp] = from.split('.');
      const [tn, tp] = to.split('.');
      return { id: `e${i}`, from: { node: fn, port: fp }, to: { node: tn, port: tp } };
    });
    const graph = {
      schema: 'rsmps/graph',
      version: 2,
      name,
      project: { width: 480, height: 270, fps: 30, duration: 4, loop: true, lengthMode: 'relative', referenceSide: 1080, ...(extra.high ? { precision: 'high' } : {}) },
      nodes: list,
      edges,
    } as unknown as GraphDoc;
    const { high: _high, ...rest } = extra;
    return { name, graph, output, seconds: 0.7, ...rest };
  };
  const P: N = ['p', 'media-in', { assets: [pic] }];
  const Q: N = ['q', 'media-in', { assets: [pic2] }];
  const A: N = ['a', 'media-in', { assets: [alpha] }];
  /** picture -> one filter */
  const one = (type: string, params: Record<string, unknown> = {}, extra: Partial<Case> & { high?: boolean } = {}, name = type) => make(name, [P, ['f', type, params]], ['p.image>f.image'], 'f', extra);
  return [
    make('gradient', [['g', 'gradient', { angle: 35 }]], [], 'g'),
    make('noise', [['n', 'noise']], [], 'n'),
    make('text', [['t', 'text', { text: 'RSMPS live', fontSize: 120 }]], [], 't'),
    one('blur', { radius: 24 }),
    one('bloom', { threshold: 0.4 }),
    one('bloom', {}, { high: true }, 'bloom rgba16float'),
    one('grain', { amount: 0.3 }),
    one('vignette'),
    make('merge', [P, A, ['m', 'merge']], ['p.image>m.background', 'a.image>m.foreground'], 'm'),
    one('displace', { amount: 40 }),
    // dot edges turn on sine and cosine of pixel positions up to 500: software graphics cards round those differently
    one('halftone', {}, { allow: 1.5 }),
    one('crt'),
    one('chromatic-aberration', { amount: 12 }),
    one('lens-distortion'),
    one('pixelate'),
    one('edge-detect'),
    one('kaleidoscope'),
    one('directional-blur'),
    one('lens-blur'),
    one('halation'),
    one('glitch'),
    make('transition', [P, Q, ['t', 'transition', { progress: 0.45 }]], ['p.image>t.a', 'q.image>t.b'], 't'),
    make('gradient-map picture stops (texture array)', [P, Q, ['f', 'gradient-map']], ['p.image>f.image', 'q.image>f.stop2'], 'f'),
    one('particle-reveal', { amount: 0.55 }, {}, 'particle-reveal cloud'),
    make('particle-reveal discs from+depth', [P, Q, ['f', 'particle-reveal', { amount: 0.5, look: 'discs' }]], ['q.image>f.image', 'p.image>f.from', 'p.image>f.depth'], 'f'),
    make('image-to-3d', [P, ['f', 'image-to-3d', { rotateY: 25, rotateX: -10 }]], ['p.image>f.image'], 'f'),
    make('object-3d', [['o', 'object-3d', { rotateY: 30, rotateX: 20 }]], [], 'o'),
    make('object-3d mipped material', [P, ['m', 'material'], ['o', 'object-3d', { rotateY: 30, rotateX: 20 }]], ['p.image>m.colorMap', 'm.material>o.material'], 'o'),
    make('sdf-render', [['s', 'sdf-shape', { shape: 'torus' }], ['r', 'sdf-render']], ['s.sdf>r.scene'], 'r'),
    make('feedback', [['n', 'noise'], ['f', 'feedback']], ['n.image>f.image'], 'f'),
    make('chain noise-displace-bloom-grain', [P, ['n', 'noise'], ['d', 'displace-map', { amount: 30 }], ['b', 'bloom'], ['g', 'grain']], ['p.image>d.image', 'n.image>d.map', 'd.image>b.image', 'b.image>g.image'], 'g'),
  ];
}

/** Every node that takes pictures and gives one, at its default settings with made-up pictures wired into all its picture inputs. */
export function everyNode(registry: Registry, pic: string, pic2: string): Case[] {
  const out: Case[] = [];
  for (const def of registry.list()) {
    const inputs = Object.entries(def.inputs as Record<string, { type: string; required?: boolean }>).filter(([name, i]) => i.type === 'image' && !/^stop\d/.test(name) && name !== 'mask');
    const port = Object.entries(def.outputs as Record<string, { type: string }>).find(([, o]) => o.type === 'image')?.[0];
    if (!inputs.length || !port || def.outputs.image === undefined) continue;
    const wired = inputs.filter(([, i], k) => i.required || k < 2);
    const nodes: NodeInstance[] = [
      { id: 'p', type: 'media-in', x: 0, y: 0, params: { assets: [pic] } },
      { id: 'q', type: 'media-in', x: 0, y: 0, params: { assets: [pic2] } },
      { id: 'f', type: def.id, x: 0, y: 0, params: {} },
    ];
    const edges = wired.map(([name], k) => ({ id: `e${k}`, from: { node: k % 2 ? 'q' : 'p', port: 'image' }, to: { node: 'f', port: name } }));
    const graph = { schema: 'rsmps/graph', version: 2, name: def.id, project: { width: 480, height: 270, fps: 30, duration: 4, loop: true, lengthMode: 'relative', referenceSide: 1080 }, nodes, edges } as unknown as GraphDoc;
    out.push({ name: def.id, graph, output: 'f', seconds: 0.7 });
  }
  return out;
}
