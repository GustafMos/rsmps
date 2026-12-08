/** Small hand-made graphs for the golden projects that no template covers (masks, layer stacks, keyframes). */
import { DEFAULT_PROJECT, type GraphDoc, type NodeInstance } from '../engine/types';

type Spec = [id: string, type: string, params?: Record<string, unknown>];

function graph(name: string, specs: Spec[], wires: string[], project: Record<string, unknown> = {}): GraphDoc {
  const nodes: NodeInstance[] = specs.map(([id, type, params], i) => ({ id, type, x: (i % 4) * 260, y: Math.floor(i / 4) * 170, params: params ?? {} }));
  const edges = wires.map((w, i) => {
    const [a, b] = w.split('>');
    const [fn, fp = 'image'] = a.split('.');
    const [tn, tp = 'image'] = b.split('.');
    return { id: `e${i + 1}`, from: { node: fn, port: fp }, to: { node: tn, port: tp } };
  });
  return { schema: 'rsmps/graph', version: 2, name, project: { ...DEFAULT_PROJECT, width: 1280, height: 720, fps: 24, duration: 4, loop: true, ...project }, nodes, edges };
}

export const HANDMADE: Record<string, () => GraphDoc> = {
  /** Two pictures joined through a soft-edged circle mask. */
  'masks-soft-circle': () =>
    graph(
      'Masks: soft circle',
      [
        ['a', 'gradient', { kind: 'linear', angle: 45 }],
        ['b', 'noise', { scale: 120, seed: 7, colorA: [0.05, 0.1, 0.4, 1], colorB: [1, 0.8, 0.2, 1] }],
        ['m', 'shape-mask', {}],
        ['f', 'mask-feather', { radius: 24 }],
        ['mix', 'merge', {}],
        ['out', 'image-out'],
      ],
      ['a>m.reference', 'm.mask>f.mask', 'a>mix.background', 'b>mix.foreground', 'f.mask>mix.mask', 'mix>out'],
    ),
  /** A stack of shapes joined with different blend modes. */
  'stack-blend-modes': () =>
    graph(
      'Stack: blend modes',
      [
        ['bg', 'gradient', { kind: 'linear', angle: 90 }],
        ['s1', 'shape', { kind: 'circle', x: 0.35, y: 0.5, width: 0.7, height: 0.7, fill: [1, 0.2, 0.2, 1] }],
        ['s2', 'shape', { kind: 'circle', x: 0.6, y: 0.45, width: 0.7, height: 0.7, fill: [0.2, 0.9, 0.3, 1] }],
        ['m1', 'merge', { mode: 'normal' }],
        ['m2', 'merge', { mode: 'screen', opacity: 0.8 }],
        ['out', 'image-out'],
      ],
      ['bg>m1.background', 's1>m1.foreground', 'm1>m2.background', 's2>m2.foreground', 'm2>out'],
    ),
  /** A portrait picture with a flat color on top, scaled up by Transform, Top size "Fit inside": the color must cover the whole portrait frame. */
  'stack-portrait-color': () =>
    graph(
      'Stack: color over a portrait picture',
      [
        ['bg', 'gradient', { kind: 'linear', angle: 90 }],
        ['p', 'resize', { mode: 'exact', width: 270, height: 480 }],
        ['c', 'color', { color: [1, 0.55, 0.1, 1] }],
        ['t', 'transform', { scale: 1.4, translate: [-0.04, 0.13] }],
        ['st', 'stack', { fit: 'contain', opacity: 0.8 }],
        ['out', 'image-out'],
      ],
      ['bg>p.image', 'p.image>st.images', 'c.color>t.image', 't.image>st.images', 'st.image>out'],
    ),
  /** A shape moved by Animate and sized by Keyframes. */
  'keyframes-moving-shape': () =>
    graph(
      'Keyframes: moving shape',
      [
        ['bg', 'gradient', { kind: 'linear', angle: 0 }],
        ['x', 'animate', { wave: 'saw-up', from: 0.15, to: 0.85, cycles: 1 }],
        ['k', 'keyframes', {}],
        ['s', 'shape', { kind: 'star', y: 0.5, fill: [1, 0.85, 0.2, 1] }],
        ['mix', 'merge', {}],
        ['out', 'image-out'],
      ],
      ['x.value>s.x', 'k.value>s.width', 'k.value>s.height', 'bg>mix.background', 's>mix.foreground', 'mix>out'],
    ),
};
