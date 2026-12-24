/** "Fall through pictures": a web page you fall through, with made-up pictures, built only from nodes. */
import { build } from './templates-build';
import type { GraphDoc } from '../engine/types';

const smoothCurve = (keys: [number, number][]) => ({ keys: keys.map(([t, v]) => ({ t, v, interp: 'smooth' })) });

export function fallThroughGraph(): GraphDoc {
  const curve = (id: string, at: [number, number], label: string, keys: [number, number][]) => ({ id, type: 'curve-remap', at, label, params: { curve: smoothCurve(keys) } });
  const g = build(
    'Fall through pictures',
    [
      { id: 'page', type: 'page-input', at: [0, 300], label: 'Scroll and pointer', params: { sections: 3, start: 0.3, advOut: true } },
      { id: 'pics', type: 'media-pick', at: [320, 0], label: 'Your pictures' },
      { id: 'trail', type: 'pointer-trail', at: [320, 1100] },
      { id: 'before', type: 'math', at: [320, 560], label: 'The next one, further off', params: { op: 'subtract', b: 1 } },
      { id: 'flight', type: 'depth-flight', at: [640, 0], label: 'This picture' },
      { id: 'coming', type: 'depth-flight', at: [640, 560], label: 'Next picture' },
      { id: 'both', type: 'merge', at: [960, 300] },
      curve('deep', [640, 1100], 'Colors deepen', [[0, 0], [0.12, 0], [0.27, 1], [0.9, 1], [1, 0]]),
      curve('amount', [640, 1400], 'Smoke amount', [[0, 0.6], [0.12, 0.6], [0.27, 0.3], [0.77, 0.3], [1, 0.75]]),
      curve('blend', [640, 1700], 'Air turns to the next', [[0, 0], [0.75, 0], [1, 1]]),
      { id: 'sky', type: 'cloud-tunnel', at: [1280, 0], label: 'Sky and smoke', params: { repeat: 3 } },
      { id: 'shafts', type: 'light-shafts', at: [1600, 0], params: { amount: 0.22 } },
      { id: 'bloom', type: 'bloom', at: [1920, 0], params: { threshold: 0.7, softness: 0.3, radius: 22, intensity: 0.2 } },
      { id: 'grain', type: 'grain', at: [2240, 0], params: { amount: 0.08, size: 1 } },
      { id: 'out', type: 'image-out', at: [2560, 0] },
    ],
    [
      'page.section>pics.index',
      'pics>flight',
      'page.progress>flight.progress',
      'page.pointerX>flight.lookX',
      'page.pointerY>flight.lookY',
      'page.progress>before.a',
      'pics.next>coming',
      'before.value>coming.progress',
      'page.pointerX>coming.lookX',
      'page.pointerY>coming.lookY',
      'coming>both.background',
      'flight>both.foreground',
      'trail.map>flight.push',
      'trail.map>sky.push',
      'page.progress>deep.value',
      'page.progress>amount.value',
      'page.progress>blend.value',
      'both>sky.behind',
      'flight.depth>sky.depth',
      'page.position>sky.fall',
      'pics>sky.colors',
      'pics.next>sky.nextColors',
      'deep.value>sky.deep',
      'amount.value>sky.amount',
      'blend.value>sky.blend',
      'sky>shafts',
      'shafts>bloom',
      'bloom>grain',
      'grain>out',
    ],
    { duration: 12, loop: true },
  );
  return {
    ...g,
    nodes: g.nodes.map((n) => ({ ...n, frame: 'steps' })),
    frames: [{ id: 'steps', label: '1 Press play: you fall through three pictures.  2 Add your own to Your pictures and set Sections on Scroll and pointer.  3 Wire a depth map into a Depth map for more depth.', color: '#8ab4ff' }],
  };
}
