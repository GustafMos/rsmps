import './plugins.css';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { pluginHost } from '../../io/plugin-host';
import { useApp, useEd } from '../store/context';
import { PackBoundary } from './boundary';
import { usePluginHost } from './hooks';
import { makePluginEditor } from './runtime';

interface Box { l: number; t: number; w: number; h: number }

/**
 * Viewer overlays plugin packs add for a node type (`api.viewer.addOverlay`), shown while exactly one node of that type is selected.
 * The overlay fills the viewer and lets pointer events through; its own handles set `pointer-events: auto`. It gets:
 *  node, nodeId, params, setParam(key, value) (an ordinary edit: undo works), ed (the editor), width, height (the picture in pixels),
 *  box (where the picture sits inside the overlay, in CSS pixels), toPicture(clientX, clientY) -> [u, v] (0..1 of the picture, may leave 0..1),
 *  toScreen(u, v) -> { x, y } (CSS pixels inside the overlay).
 */
export function PluginOverlays({ stage, width, height }: { stage: RefObject<HTMLDivElement | null>; width: number; height: number }) {
  const { ed } = useApp();
  usePluginHost();
  const node = useEd((s) => (s.selection.length === 1 ? s.level.nodes.find((n) => n.id === s.selection[0]) : undefined));
  const list = node ? pluginHost.overlaysFor(node.type) : [];
  const root = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const boxRef = useRef<Box | null>(null);
  boxRef.current = box;
  useEffect(() => {
    if (!list.length) return;
    let raf = 0;
    const read = () => {
      raf = requestAnimationFrame(read);
      const r = stage.current?.getBoundingClientRect();
      const o = root.current?.getBoundingClientRect();
      if (!r || !o || !r.width || !r.height) return;
      const next = { l: r.left - o.left, t: r.top - o.top, w: r.width, h: r.height };
      setBox((cur) => (cur && Math.abs(cur.l - next.l) < 0.25 && Math.abs(cur.t - next.t) < 0.25 && Math.abs(cur.w - next.w) < 0.25 && Math.abs(cur.h - next.h) < 0.25 ? cur : next));
    };
    read();
    return () => cancelAnimationFrame(raf);
  }, [stage, list.length]);
  if (!node || !list.length) return null;
  const toPicture = (clientX: number, clientY: number): [number, number] => {
    const r = stage.current?.getBoundingClientRect();
    return r && r.width && r.height ? [(clientX - r.left) / r.width, (clientY - r.top) / r.height] : [0, 0];
  };
  const toScreen = (u: number, v: number) => {
    const b = boxRef.current;
    return b ? { x: b.l + u * b.w, y: b.t + v * b.h } : { x: 0, y: 0 };
  };
  const props = { node, nodeId: node.id, params: node.params, setParam: (key: string, value: unknown) => ed.setParam(node.id, key, value), ed: makePluginEditor(ed), width, height, box, toPicture, toScreen };
  return (
    <div ref={root} className="rs-plugin-overlay" data-nodrag>
      {box && list.map((o, i) => (
        <PackBoundary key={`${o.packId}:${i}`} what={`A viewer tool from ${pluginHost.info(o.packId)?.name ?? o.packId}`}>
          <o.Component {...props} />
        </PackBoundary>
      ))}
    </div>
  );
}
