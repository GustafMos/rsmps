import { useRef } from 'react';
import { BODY_IDS, FIGURE, PART_POINT, RAGDOLL_PARTS } from '../../engine/lib/ragdoll/parts';
import type { RagdollPart } from '../../engine/types';
import type { NodeInstance } from '../../engine/types';
import { useApp } from '../store/context';
import './ragdoll.css';

type Dir = [number, number, number];
const asDir = (v: unknown): Dir => {
  if (Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every((n) => typeof n === 'number' && Number.isFinite(n))) {
    const l = Math.hypot(v[0], v[1], v[2]);
    if (l > 1e-6) return [v[0] / l, v[1] / l, v[2] / l];
  }
  return [0, 0, -1];
};
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const DEPTHS = [
  { id: 'front', label: 'From the front', z: -0.7, title: 'The hit comes at the character from the front, so it is pushed backward.' },
  { id: 'side', label: 'Side on', z: 0, title: 'The hit comes from the side, level with the character.' },
  { id: 'behind', label: 'From behind', z: 0.7, title: 'The hit comes from behind, so it is pushed forward.' },
] as const;
const depthOf = (z: number) => (z < -0.3 ? 'front' : z > 0.3 ? 'behind' : 'side');
const pointOf = (part: RagdollPart): [number, number] => {
  const pp = PART_POINT[part] ?? PART_POINT.chest;
  const [ax, ay, bx, by] = FIGURE[pp.body];
  return [ax + (bx - ax) * pp.t, ay + (by - ay) * pp.t];
};
const ARROW = 0.3;

/**
 * Inspector picture of the Ragdoll node, shown when Hit is on: a small front view of a body. Tap it to pick where the hit lands (a red dot), drag
 * the arrow's tail to aim the push in the front view, and choose whether it comes from the front, the side or behind. It sets Hit where and the
 * hit direction (a unit vector in the character's own frame: +x its left, +y up, +z the way it faces).
 */
export function RagdollPanel({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef(false);
  if (node.params.hitOn !== true) return null;
  const part = (RAGDOLL_PARTS.some((p) => p.value === node.params.hitPart) ? node.params.hitPart : 'chest') as RagdollPart;
  const dir = asDir(node.params.hitDir);
  const [hx, hy] = pointOf(part);
  const flat = Math.hypot(dir[0], dir[1]);
  const depth = depthOf(dir[2]);
  const label = RAGDOLL_PARTS.find((p) => p.value === part)?.label ?? 'Chest';

  // svg coordinates are the body's own (x to the picture's right, y UP) with y flipped by the viewBox
  const toWorld = (e: { clientX: number; clientY: number }): [number, number] | null => {
    const el = svg.current;
    const m = el?.getScreenCTM();
    if (!el || !m) return null;
    const pt = el.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const q = pt.matrixTransform(m.inverse());
    return [q.x, -q.y];
  };
  const set = (patch: Record<string, unknown>) => ed.setParams(node.id, patch, `ragdoll:${node.id}`);
  const pick = (e: React.PointerEvent) => {
    const w = toWorld(e);
    if (!w) return;
    let best = part;
    let bd = Infinity;
    for (const p of RAGDOLL_PARTS) {
      const [x, y] = pointOf(p.value);
      const d = Math.hypot(x - w[0], y - w[1]);
      if (d < bd) { bd = d; best = p.value; }
    }
    if (best !== part) set({ hitPart: best });
  };
  const aim = (e: React.PointerEvent) => {
    const w = toWorld(e);
    if (!w) return;
    // the push goes from where the tail is toward the dot
    const vx = hx - w[0], vy = hy - w[1];
    const l = Math.hypot(vx, vy);
    if (l < 0.02) return;
    const z = dir[2];
    const f = Math.sqrt(Math.max(0, 1 - z * z));
    set({ hitDir: [r3((vx / l) * f), r3((vy / l) * f), r3(z)] });
  };
  const setDepth = (id: (typeof DEPTHS)[number]['id']) => {
    const z = DEPTHS.find((d) => d.id === id)!.z;
    const f = Math.sqrt(1 - z * z);
    const [ux, uy] = flat > 0.02 ? [dir[0] / flat, dir[1] / flat] : [-1, 0];
    set({ hitDir: z === 0 || flat > 0.02 ? [r3(ux * f), r3(uy * f), z] : [0, 0, z < 0 ? -1 : 1] });
  };
  // the invisible hit circle is at least 44 px across on screen (the figure is 1.6 units wide)
  const figW = svg.current?.getBoundingClientRect().width || 0;
  const grabR = figW > 0 ? Math.max(0.13, 22 / (figW / 1.6)) : 0.2;
  const straight = flat < 0.05;
  const tx = straight ? hx - ARROW : hx - (dir[0] / flat) * ARROW;
  const ty = straight ? hy : hy - (dir[1] / flat) * ARROW;
  // arrow head: a small triangle at the dot, pointing along the push
  const ax = straight ? 1 : dir[0] / flat, ay = straight ? 0 : dir[1] / flat;
  const head = [[hx - ax * 0.02, hy - ay * 0.02], [hx - ax * 0.12 - ay * 0.06, hy - ay * 0.12 + ax * 0.06], [hx - ax * 0.12 + ay * 0.06, hy - ay * 0.12 - ax * 0.06]];

  return (
    <div className="rs-insp__sec rs-ragpick" data-ragdoll-picker>
      <div className="rs-caps">Where the hit lands</div>
      <p className="rs-insp__hint">Tap the body to choose where it is hit. Drag the round red handle to aim the arrow: it shows the way the hit pushes.</p>
      <svg
        ref={svg}
        className="rs-ragpick__fig"
        viewBox="-0.8 -2.0 1.6 2.1"
        role="img"
        aria-label={`Front view of the body. Hit: ${label}. Tap to choose another spot.`}
        onPointerDown={(e) => { if (!drag.current) pick(e); }}
      >
        <line x1={-0.6} x2={0.6} y1={0} y2={0} className="rs-ragpick__floor" />
        {BODY_IDS.map((id) => {
          const [x1, y1, x2, y2, r] = FIGURE[id];
          return <line key={id} x1={x1} y1={-y1} x2={x2} y2={-y2} strokeWidth={Math.max(0.03, r * 2)} className="rs-ragpick__body" />;
        })}
        {RAGDOLL_PARTS.map((p) => {
          const [x, y] = pointOf(p.value);
          return p.value === part ? null : <circle key={p.value} cx={x} cy={-y} r={0.018} className="rs-ragpick__spot" />;
        })}
        <line x1={tx} y1={-ty} x2={hx - ax * 0.05} y2={-(hy - ay * 0.05)} className="rs-ragpick__arrow" />
        <polygon points={head.map(([x, y]) => `${x},${-y}`).join(' ')} className="rs-ragpick__head" />
        <circle cx={hx} cy={-hy} r={0.045} className="rs-ragpick__dot" />
        {straight && <text x={hx} y={-hy - 0.08} className="rs-ragpick__note" textAnchor="middle">{dir[2] < 0 ? 'in' : 'out'}</text>}
        <circle
          cx={tx}
          cy={-ty}
          r={grabR}
          className="rs-ragpick__grab"
          data-ragdoll-handle
          onPointerDown={(e) => { drag.current = true; e.currentTarget.setPointerCapture(e.pointerId); e.stopPropagation(); aim(e); }}
          onPointerMove={(e) => { if (drag.current) aim(e); }}
          onPointerUp={(e) => { drag.current = false; e.currentTarget.releasePointerCapture(e.pointerId); }}
          onPointerCancel={() => { drag.current = false; }}
        />
        <circle cx={tx} cy={-ty} r={0.05} className="rs-ragpick__tail" pointerEvents="none" />
      </svg>
      <div className="rs-ragpick__label">Hit: {label.toLowerCase()}</div>
      <div className="rs-objphys__seg" role="radiogroup" aria-label="Which way the hit comes from">
        {DEPTHS.map((d) => (
          <button key={d.id} role="radio" aria-checked={depth === d.id} className={`rs-btn${depth === d.id ? ' is-on' : ''}`} data-ragdoll-depth={d.id} title={d.title} onClick={() => setDepth(d.id)}>
            {d.label}
          </button>
        ))}
      </div>
    </div>
  );
}
