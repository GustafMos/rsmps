import { useEffect, useRef, useState, type RefObject } from 'react';
import { frameOf, parsePoints, type UserPoint } from '../../engine/lib/ai-mask-math';
import { useApp, useEd, usePlayer } from '../store/context';
import { AiMaskDownload, useAiMaskModel } from '../inspector/AiMaskPanel';

/**
 * Tapping for the AI Mask node (the node's own viewer tool, like the Roto Paint brush). While the node is selected a tap on the picture
 * adds a point to its `points` param: Keep (green) or Remove (red) by the node's "Include points" setting, the other one with Alt or a right click;
 * a tap on an existing dot deletes it. Every edit is one undo step. Dragging still pans the picture: only a quick tap counts.
 * Dots are drawn only while the node is selected (this component is only mounted then).
 */
const HIT = 20; // px: how close a tap must be to a dot to delete it
const DOT = 18;

export function AiMaskOverlay({ nodeId, stage }: { nodeId: string; stage: RefObject<HTMLDivElement | null> }) {
  const { ed, io } = useApp();
  const node = useEd((s) => s.level.nodes.find((n) => n.id === nodeId));
  const fps = useEd((s) => s.graph.project.fps);
  const model = useAiMaskModel();
  const hasPicture = usePlayer((s) => !!s.imageSize);
  const points = parsePoints(node?.params.points);
  const tapMode = node?.params.tapMode === 'remove' ? 'remove' : 'keep';
  const [rect, setRect] = useState<{ l: number; t: number; w: number; h: number } | null>(null);
  const [seconds, setSeconds] = useState(() => io.player.getState().seconds);
  const [short, setShort] = useState(false); // a docked strip on a phone: no room for the bar (the full viewer and the inspector have it)
  const root = useRef<HTMLDivElement>(null);
  const live = useRef({ points, tapMode, fps, model: model.state });
  live.current = { points, tapMode, fps, model: model.state };

  useEffect(() => io.player.subscribe((s) => { if (!s.playing) setSeconds(s.seconds); }), [io]);

  useEffect(() => {
    const read = () => {
      const r = stage.current?.getBoundingClientRect();
      const o = root.current?.getBoundingClientRect();
      if (!r || !o) return;
      setShort(o.height < 200);
      setRect((cur) => (cur && Math.abs(cur.l - (r.left - o.left)) < 0.5 && Math.abs(cur.t - (r.top - o.top)) < 0.5 && Math.abs(cur.w - r.width) < 0.5 && Math.abs(cur.h - r.height) < 0.5 ? cur : { l: r.left - o.left, t: r.top - o.top, w: r.width, h: r.height }));
    };
    read();
    const id = setInterval(read, 100);
    return () => clearInterval(id);
  }, [stage]);

  // A tap: pressed and released close by and soon. Dragging is the viewer's pan and is left alone.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    let down: { x: number; y: number; t: number; id: number; button: number; alt: boolean } | null = null;
    const onDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('[data-nodrag]') || e.pointerId === 90001) return;
      down = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId, button: e.button, alt: e.altKey };
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (!d || d.id !== e.pointerId || (d.button !== 0 && d.button !== 2)) return;
      if (e.timeStamp - d.t > 450 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) return;
      const r = el.getBoundingClientRect();
      const nx = (e.clientX - r.left) / r.width;
      const ny = (e.clientY - r.top) / r.height;
      if (nx < 0 || ny < 0 || nx > 1 || ny > 1) return;
      const cur = live.current;
      if (cur.model !== 'ready') return; // the download button is in the bar; a tap cannot do anything without the model
      // a tap on a dot deletes it
      let near = -1;
      let best = HIT;
      cur.points.forEach((p, i) => {
        const dist = Math.hypot((p.x - nx) * r.width, (p.y - ny) * r.height);
        if (dist <= best) {
          best = dist;
          near = i;
        }
      });
      if (near >= 0) {
        ed.setParams(nodeId, { points: cur.points.filter((_, i) => i !== near).map(clean) });
        return;
      }
      const keep = (cur.tapMode === 'keep') !== (d.alt || d.button === 2);
      const frame = Math.max(0, Math.round(io.player.getState().seconds * cur.fps));
      const added: UserPoint = { x: Number(nx.toFixed(4)), y: Number(ny.toFixed(4)), keep, frame };
      ed.setParams(nodeId, { points: [...cur.points, added].map(clean) });
    };
    const noMenu = (e: Event) => e.preventDefault();
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('contextmenu', noMenu);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('contextmenu', noMenu);
    };
  }, [stage, ed, io, nodeId]);

  const frame = Math.round(seconds * fps);
  const needsModel = model.state !== 'ready';
  return (
    <div ref={root} className="rs-mm">
      {rect && hasPicture &&
        points.map((p, i) => (
          <span
            key={i}
            className={`rs-mm__dot ${p.keep ? 'is-keep' : 'is-remove'}${frameOf(p) !== frame && points.some((q) => frameOf(q) === frame) ? ' is-other' : ''}`}
            style={{ left: rect.l + p.x * rect.w - DOT / 2, top: rect.t + p.y * rect.h - DOT / 2, width: DOT, height: DOT }}
            title={p.keep ? 'Keep (tap to delete)' : 'Remove (tap to delete)'}
          />
        ))}
      {needsModel && short ? null : needsModel ? (
        <div className="rs-mm__bar rs-viewer__chip rs-mm__bar--model" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
          <AiMaskDownload compact />
        </div>
      ) : (
        short ? null : (
        <>
          {!points.length && (
            <div className="rs-mm__hint rs-viewer__chip" role="status">
              Tap the thing you want to cut out
            </div>
          )}
          <div className="rs-mm__bar rs-viewer__chip" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
            <button className={`rs-btn rs-mm__keep${tapMode === 'keep' ? ' is-on' : ''}`} onClick={() => ed.setParam(nodeId, 'tapMode', 'keep')} title="A tap adds the tapped thing to the cutout">
              Keep
            </button>
            <button className={`rs-btn rs-mm__remove${tapMode === 'remove' ? ' is-on' : ''}`} onClick={() => ed.setParam(nodeId, 'tapMode', 'remove')} title="A tap takes the tapped thing out of the cutout (Alt or right click does it for one tap)">
              Remove
            </button>
            <button className="rs-btn rs-btn--ghost rs-btn--danger" disabled={!points.length} onClick={() => ed.setParams(nodeId, { points: [] })}>
              Clear points
            </button>
          </div>
        </>
        )
      )}
    </div>
  );
}

const clean = (p: UserPoint) => (p.frame === undefined ? { x: p.x, y: p.y, keep: p.keep } : { x: p.x, y: p.y, keep: p.keep, frame: p.frame });
