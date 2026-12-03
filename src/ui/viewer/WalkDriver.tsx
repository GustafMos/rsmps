import { useEffect, useRef, useState } from 'react';
import { cameraAngles, type WalkState } from '../../engine/lib/walk';
import type { CameraValue } from '../../engine/types';
import { trackPointer } from '../lib/drag';
import { axesFromKeys, keyName, keysOf, lookFromDrag, mergeAxes, stepWalk, stickAxes } from '../lib/walkMove';
import { useApp, useEd } from '../store/context';
import { stopWalking, useWalkingId } from '../store/walk';
import { Icon } from '../components/Icon';
import './walk.css';

const STICK_RADIUS = 52;
const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** The viewer's side of Walk Controls: while a node is walking, keys, drags and the joystick change its numbers (see lib/walkMove.ts). */
export function WalkDriver() {
  const id = useWalkingId();
  return id ? <Walking key={id} nodeId={id} /> : null;
}

function Walking({ nodeId }: { nodeId: string }) {
  const { ed, io } = useApp();
  const node = useEd((s) => s.level.nodes.find((n) => n.id === nodeId));
  const path = useEd((s) => s.path);
  const graph = useEd((s) => s.graph);
  const edges = useEd((s) => s.level.edges);
  const [stick, setStick] = useState({ x: 0, y: 0 });
  const [fly, setFly] = useState<{ up: boolean; down: boolean }>({ up: false, down: false });
  const nodeRef = useRef(node);
  nodeRef.current = node;
  const held = useRef(new Set<string>());
  const look = useRef({ dTurn: 0, dLook: 0 });
  const joy = useRef({ x: 0, z: 0, mag: 0 });
  const buttons = useRef({ up: false, down: false });
  const base = useRef({ yaw: 0, pitch: 0 });

  // the whole walk is one undo step: the edits share a key, and the hold keeps them together
  useEffect(() => {
    ed.beginHold();
    io.player.setInteractive(true); // a smaller, cheaper preview while moving; one full-quality render follows when this ends
    return () => {
      io.player.setInteractive(false);
      ed.endHold();
    };
  }, [ed, io]);

  // the way the input camera faces: the node's own output minus its turn and look
  const camEdge = edges.find((e) => e.to.node === nodeId && e.to.port === 'camera');
  const camFrom = camEdge ? `${camEdge.from.node}:${camEdge.from.port}` : '';
  const exists = !!node;
  useEffect(() => {
    if (!exists) return;
    let dead = false;
    const full = path.length ? [...path, nodeId].join('/') : nodeId;
    io.evaluate(graph, full, { port: 'camera', seconds: io.player.getState().seconds, item: ed.state.item })
      .then((v) => {
        if (dead || !v || typeof v !== 'object' || !('kind' in v) || v.kind !== 'camera') return;
        const a = cameraAngles(v as CameraValue);
        const p = nodeRef.current?.params ?? {};
        base.current = { yaw: a.yaw - num(p.turn, 0), pitch: a.pitch - num(p.lookUp, 0) };
      })
      .catch(() => undefined);
    return () => {
      dead = true;
    };
    // only when the wiring changes: the walking itself changes the output, never the base
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camFrom, exists]);

  // a node that is gone (deleted, or another level was opened) ends the walk
  useEffect(() => {
    if (!node) stopWalking();
  }, [node]);

  // keys
  useEffect(() => {
    const bound = (e: KeyboardEvent): boolean => {
      const k = keyName(e);
      const keys = keysOf(nodeRef.current?.params ?? {});
      return Object.values(keys).includes(k) || k.startsWith('arrow');
    };
    const typing = (e: KeyboardEvent): boolean => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        stopWalking();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (!bound(e)) return;
      held.current.add(keyName(e));
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const up = (e: KeyboardEvent) => {
      held.current.delete(keyName(e));
    };
    const clear = () => held.current.clear();
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', clear);
    };
  }, []);

  // one step per animation frame
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      const n = nodeRef.current;
      if (!n) return;
      const p = n.params;
      const keys = keysOf(p);
      const axes = mergeAxes(axesFromKeys(held.current, keys), { x: joy.current.x, z: joy.current.z, y: (buttons.current.up ? 1 : 0) - (buttons.current.down ? 1 : 0), run: joy.current.mag > 0.98 });
      const l = look.current;
      const dTurn = l.dTurn;
      const dLook = l.dLook;
      look.current = { dTurn: 0, dLook: 0 };
      if (!axes.x && !axes.y && !axes.z && !axes.turn && !dTurn && !dLook) return;
      const cur: WalkState = { moveX: num(p.moveX, 0), moveY: num(p.moveY, 0), moveZ: num(p.moveZ, 0), turn: num(p.turn, 0), lookUp: num(p.lookUp, 0) };
      const next = stepWalk(cur, axes, { dTurn, dLook }, { mode: p.mode === 'fly' ? 'fly' : 'walk', speed: num(p.speed, 0.8), dt, baseYaw: base.current.yaw, basePitch: base.current.pitch });
      const patch: Record<string, number> = {};
      for (const k of Object.keys(next) as (keyof WalkState)[]) if (next[k] !== cur[k]) patch[k] = next[k];
      if (Object.keys(patch).length) {
        nodeRef.current = { ...n, params: { ...p, ...patch } };
        ed.setParams(nodeId, patch, `walk:${nodeId}`);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [ed, nodeId]);

  // dragging anywhere on the picture looks around
  const onLookDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    let x = e.clientX;
    let y = e.clientY;
    trackPointer(
      e.nativeEvent,
      (ev) => {
        const d = lookFromDrag(ev.clientX - x, ev.clientY - y, num(nodeRef.current?.params.lookSpeed, 0.3));
        x = ev.clientX;
        y = ev.clientY;
        look.current = { dTurn: look.current.dTurn + d.dTurn, dLook: look.current.dLook + d.dLook };
      },
      () => undefined,
    );
  };

  const onStickDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const set = (ev: { clientX: number; clientY: number }) => {
      const dx = ev.clientX - cx;
      const dy = ev.clientY - cy;
      joy.current = stickAxes(dx, dy, STICK_RADIUS);
      const len = Math.hypot(dx, dy) || 1;
      const m = Math.min(STICK_RADIUS, len);
      setStick({ x: (dx / len) * m, y: (dy / len) * m });
    };
    set(e);
    trackPointer(e.nativeEvent, set, () => {
      joy.current = { x: 0, z: 0, mag: 0 };
      setStick({ x: 0, y: 0 });
    });
  };

  const hold = (which: 'up' | 'down') => (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    buttons.current[which] = true;
    setFly((f) => ({ ...f, [which]: true }));
    trackPointer(e.nativeEvent, () => undefined, () => {
      buttons.current[which] = false;
      setFly((f) => ({ ...f, [which]: false }));
    });
  };

  const isFly = node?.params.mode === 'fly';
  return (
    <div className="rs-walk" data-nodrag data-walk-overlay onPointerDown={onLookDown}>
      <div className="rs-walk__chip rs-viewer__chip" role="status" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
        <span className="rs-ps__dot" /> Walking — <span className="rs-walk__esc">Esc</span><span className="rs-walk__tap">tap ×</span> to stop
        <button className="rs-btn rs-btn--ghost rs-walk__stop" onClick={stopWalking} aria-label="Stop walking" title="Stop walking">
          <Icon name="close" size={14} />
        </button>
      </div>
      <p className="rs-walk__help">Drag to look around</p>
      <div className="rs-walk__stick" data-walk-stick aria-label="Joystick: drag to move" onPointerDown={onStickDown}>
        <div className="rs-walk__thumb" style={{ transform: `translate(${stick.x}px, ${stick.y}px)` }} />
      </div>
      {isFly && (
        <div className="rs-walk__ud">
          <button className={`rs-btn rs-walk__btn${fly.up ? ' is-on' : ''}`} aria-label="Go up" onPointerDown={hold('up')}>▲</button>
          <button className={`rs-btn rs-walk__btn${fly.down ? ' is-on' : ''}`} aria-label="Go down" onPointerDown={hold('down')}>▼</button>
        </div>
      )}
    </div>
  );
}
