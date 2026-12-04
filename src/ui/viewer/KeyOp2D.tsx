import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { AnyNodeDef } from '../../engine/types';
import { drivenParams } from '../lib/xform3d';
import { useApp } from '../store/context';
import { onKeyOpRequest } from './gizmoBus';
import { angleStep, clampTo, dragScale, roundTo, screenAngle } from './gizmoMath';
import { lastMouse, runKeyOp, type OpAdapter } from './keyOp';
import { hintText, signed, wiredNote, type Axis, type OpInfo } from './xformKeys';

/**
 * Transform keys (G / M, R, S) for the 2D Transform node: Move changes `translate`, Turn `rotate`, Size `scale` (X / Y lock: the matching
 * part of `stretch`). It draws nothing until a key operation runs; then it shows the hint chip and the coloured axis line through the
 * point the picture turns and grows around (its pivot, carried along by the move).
 */
export function KeyOp2D({ nodeId, def, stage, width, height }: { nodeId: string; def: AnyNodeDef; stage: RefObject<HTMLDivElement | null>; width: number; height: number }) {
  const { ed } = useApp();
  const [info, setInfo] = useState<OpInfo | null>(null);
  const [centre, setCentre] = useState<{ x: number; y: number } | null>(null);
  const [origin, setOrigin] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const lockRef = useRef<Axis | null>(null);
  const stop = useRef<((cancel?: boolean) => void) | null>(null);
  const handler = useRef<(k: 'move' | 'turn' | 'size') => boolean>(() => false);

  handler.current = (kind) => {
    if (stop.current) return true;
    const node = ed.state.level.nodes.find((n) => n.id === nodeId);
    const r = stage.current?.getBoundingClientRect();
    if (!node || !r || !r.width || !r.height) return false;
    const wired = drivenParams(def, ed.state.level.edges.filter((e) => e.to.node === nodeId).map((e) => e.to.port));
    const need = kind === 'move' ? 'translate' : kind === 'turn' ? 'rotate' : 'scale';
    if (wired.has(need)) {
      ed.toast(wiredNote(false), 'info');
      return true;
    }
    const num = (k: string, d: number) => (typeof node.params[k] === 'number' ? (node.params[k] as number) : d);
    const vec = (k: string, d: [number, number]): [number, number] => (Array.isArray(node.params[k]) ? [Number((node.params[k] as number[])[0]), Number((node.params[k] as number[])[1])] : d);
    const [tr0, st0, rot0, sc0] = [vec('translate', [0, 0]), vec('stretch', [1, 1]), num('rotate', 0), num('scale', 1)];
    const pv = vec('pivot', [0.5, 0.5]);
    // the point the picture turns and grows around, as it is on screen right now
    const c = { x: r.left + (pv[0] + tr0[0]) * r.width, y: r.top + (pv[1] + tr0[1]) * r.height };
    const start = lastMouse() ?? { x: c.x + 100, y: c.y };
    const k = `keys2d:${nodeId}`;
    let last = screenAngle(c.x, c.y, start.x, start.y);
    let total = 0;
    const rng = (key: string): [number, number] => {
      const p = (def.params as Record<string, { min?: number; max?: number }>)[key];
      return [p?.min ?? -Infinity, p?.max ?? Infinity];
    };
    const adapter: OpAdapter = {
      axis: (a) => {
        if (a === 'z') return { ok: false, note: '2D has no Z' };
        if (kind === 'turn') return { ok: false, note: 'A picture turns one way only' };
        if (kind === 'size' && wired.has('stretch')) return { ok: false, note: 'Stretch is driven by a wire' };
        return { ok: true };
      },
      apply: ({ mouse, axis, typed }) => {
        setCentre(c);
        if (kind === 'move') {
          // translate is a fraction of the picture size, so the picture follows the mouse 1:1
          const d: [number, number] = [(mouse.x - start.x) / r.width, (mouse.y - start.y) / r.height];
          if (typed !== null) {
            d[0] = axis === 'y' ? 0 : typed / width;
            d[1] = axis === 'y' ? typed / height : 0;
          } else {
            if (axis === 'y') d[0] = 0;
            if (axis === 'x') d[1] = 0;
          }
          const next: [number, number] = [roundTo(clampTo(tr0[0] + d[0], ...rng('translate')), 4), roundTo(clampTo(tr0[1] + d[1], ...rng('translate')), 4)];
          ed.setParams(nodeId, { translate: next }, k);
          const px = axis === 'y' ? d[1] * height : d[0] * width;
          return { value: axis ? `${signed(px, 0)} px` : `${signed(d[0] * width, 0)}, ${signed(d[1] * height, 0)} px` };
        }
        if (kind === 'turn') {
          const a = screenAngle(c.x, c.y, mouse.x, mouse.y);
          total += angleStep(last, a);
          last = a;
          // clockwise is positive here; the mouse circle is measured counter-clockwise
          const deg = typed ?? (-total * 180) / Math.PI;
          ed.setParams(nodeId, { rotate: roundTo(clampTo(rot0 + deg, ...rng('rotate')), 1) }, k);
          return { value: `${signed(deg, 1)}°`, axis: null };
        }
        const dist = (p: { x: number; y: number }) => (axis === 'x' ? Math.abs(p.x - c.x) : axis === 'y' ? Math.abs(p.y - c.y) : Math.hypot(p.x - c.x, p.y - c.y));
        const base = axis === 'x' ? st0[0] : axis === 'y' ? st0[1] : sc0;
        const [min, max] = rng(axis ? 'stretch' : 'scale');
        const next = roundTo(typed !== null ? clampTo(base * typed, min, max) : dragScale(base, Math.max(8, dist(start)), dist(mouse), min, max), 3);
        ed.setParams(nodeId, axis ? { stretch: axis === 'x' ? [next, st0[1]] : [st0[0], next] } : { scale: next }, k);
        return { value: `x${Number((next / base).toFixed(2))}` };
      },
    };
    stop.current = runKeyOp({
      ed,
      kind,
      adapter,
      start,
      lock: { get: () => lockRef.current, set: (a) => { lockRef.current = a; } },
      onInfo: setInfo,
      onEnd: () => { stop.current = null; setCentre(null); },
    });
    return true;
  };
  useEffect(() => onKeyOpRequest((k) => handler.current(k), 1), []);
  useEffect(() => () => stop.current?.(true), []);

  // where this overlay sits on screen, to turn the point on the picture into a point of the overlay
  useLayoutEffect(() => {
    const o = root.current?.getBoundingClientRect();
    if (o) setOrigin((cur) => (cur && cur.x === o.left && cur.y === o.top && cur.w === o.width && cur.h === o.height ? cur : { x: o.left, y: o.top, w: o.width, h: o.height }));
  }, [info]);

  if (!info) return null;
  const axis = info.axis;
  const cx = centre && origin ? centre.x - origin.x : 0;
  const cy = centre && origin ? centre.y - origin.y : 0;
  return (
    <div ref={root} className="rs-giz is-modal" data-2d="yes">
      {axis && centre && origin && (
        <svg className="rs-giz__svg" width={origin.w} height={origin.h} viewBox={`0 0 ${origin.w} ${origin.h}`} pointerEvents="none" data-lock={axis}>
          <g className={`rs-giz__axis rs-giz__axis--${axis}`} transform={`translate(${cx} ${cy})`}>
            <line className="rs-giz__axisunder" x1={axis === 'x' ? -origin.w : 0} y1={axis === 'y' ? -origin.h : 0} x2={axis === 'x' ? origin.w : 0} y2={axis === 'y' ? origin.h : 0} />
            <line x1={axis === 'x' ? -origin.w : 0} y1={axis === 'y' ? -origin.h : 0} x2={axis === 'x' ? origin.w : 0} y2={axis === 'y' ? origin.h : 0} />
          </g>
        </svg>
      )}
      <div className="rs-giz__keys rs-viewer__chip" role="status" data-nodrag>{hintText(info, true)}</div>
    </div>
  );
}
