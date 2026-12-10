import { useEffect, useRef, useState } from 'react';
import { defOf } from '../../engine/group';
import { pointsFromTerrain } from '../../engine/lib/points';
import { pointsOnCpu } from '../../engine/lib/points-gpu';
import type { PointsValue, TerrainValue } from '../../engine/types';
import { useApp, useEd } from '../store/context';
import { NOTHING_SELECTED, NO_POINTS_NOTE, PICTURE_NOTE, cellText, chooseSource, dataColumns, headerLine, swatchColor, toPointsSync, visibleRange, type DataColumn, type DataSource } from './dataRows';
import './data-view.css';

const ROW_H = 24;
const PLAYING_MS = 250; // while playing, read at most about four times a second
const IDLE_MS = 60;

type Shown = { status: 'none' } | { status: 'text'; text: string } | { status: 'points'; title: string; points: PointsValue; source: DataSource };

/** Reads the node's output on demand: when the node, the graph or the frame changes, throttled. Never renders anything extra itself. */
function useNodeData(nodeId: string | null): Shown {
  const { io, ed, playerStore } = useApp();
  const graph = useEd((s) => s.graph);
  const [shown, setShown] = useState<Shown>({ status: 'none' });
  useEffect(() => {
    if (!nodeId) {
      setShown({ status: 'none' });
      return;
    }
    const node = ed.level.nodes.find((n) => n.id === nodeId);
    const def = defOf(ed.registry, node);
    if (!node || !def) {
      setShown({ status: 'none' });
      return;
    }
    const title = node.label || def.title;
    const source = chooseSource(def.outputs as Record<string, { type: string }>);
    if (source.kind === 'picture') return setShown({ status: 'text', text: PICTURE_NOTE }), undefined;
    if (source.kind === 'none') return setShown({ status: 'text', text: NO_POINTS_NOTE }), undefined;
    let dead = false;
    let busy = false;
    let again = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    const run = async () => {
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      last = performance.now();
      try {
        const v = await io.evaluate(graph, ed.fullId(nodeId), { port: source.port, seconds: io.player.getState().seconds, item: ed.state.item, proxy: 1 });
        if (dead) return;
        let p: PointsValue | null = toPointsSync(v);
        if (!p && (v as { kind?: string } | null)?.kind === 'terrain') p = await pointsFromTerrain(io.engine.gpu, v as TerrainValue);
        // points that only live on the graphics card: read them back once to fill the table
        if (p && p.gpu && p.count > 0 && p.P.length < p.count * 3) p = await pointsOnCpu(io.engine.gpu.facade(), p);
        if (dead) return;
        setShown(p ? { status: 'points', title, points: p, source } : { status: 'text', text: `${title} has nothing to show right now. Check that its inputs are wired.` });
      } catch {
        if (!dead) setShown({ status: 'text', text: `${title} could not be read right now.` });
      } finally {
        busy = false;
        if (again && !dead) {
          again = false;
          schedule();
        }
      }
    };
    const schedule = () => {
      if (timer) return;
      const gap = playerStore.get().playing ? PLAYING_MS : IDLE_MS;
      timer = setTimeout(() => {
        timer = undefined;
        void run();
      }, Math.max(0, gap - (performance.now() - last)));
    };
    schedule();
    // the frame changes while playing or scrubbing: read again (throttled)
    let sec = io.player.getState().seconds;
    const poll = setInterval(() => {
      const s = io.player.getState().seconds;
      if (s !== sec) {
        sec = s;
        schedule();
      }
    }, 120);
    return () => {
      dead = true;
      clearInterval(poll);
      if (timer) clearTimeout(timer);
    };
  }, [nodeId, graph, io, ed, playerStore]);
  return shown;
}

function Table({ points, columns }: { points: PointsValue; columns: DataColumn[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, h: 400 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setView((v) => (v.h === el.clientHeight ? v : { ...v, h: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { first, last } = visibleRange(view.top, view.h, ROW_H, points.count);
  const rows = [];
  for (let i = first; i < last; i++) {
    rows.push(
      <div key={i} className="rs-dv__row" style={{ top: i * ROW_H }} role="row">
        <span className="rs-dv__cell rs-dv__cell--n" role="cell">{i}</span>
        <span className="rs-dv__cell rs-dv__cell--pos" role="cell">{cellText(points, 'position', i)}</span>
        {columns.map((c) => (
          <span key={c.key} className={`rs-dv__cell${c.swatch ? ' rs-dv__cell--color' : ''}`} role="cell">
            {c.swatch && <i className="rs-dv__swatch" style={{ background: swatchColor(points, c, i) }} />}
            {cellText(points, c, i)}
          </span>
        ))}
      </div>,
    );
  }
  return (
    <div className="rs-dv__scroll" ref={box} onScroll={(e) => setView((v) => ({ ...v, top: e.currentTarget.scrollTop }))} role="table" aria-label="Points" aria-rowcount={points.count}>
      <div className="rs-dv__grid">
        <div className="rs-dv__head" role="row">
          <span className="rs-dv__cell rs-dv__cell--n" role="columnheader">#</span>
          <span className="rs-dv__cell rs-dv__cell--pos" role="columnheader">Position (x y z)</span>
          {columns.map((c) => (
            <span key={c.key} className="rs-dv__cell" role="columnheader" title={c.size > 1 ? `${c.size} numbers per point` : undefined}>{c.title}</span>
          ))}
        </div>
        <div className="rs-dv__body" style={{ height: points.count * ROW_H }}>{rows}</div>
      </div>
    </div>
  );
}

/** The spreadsheet of the points of one node and their values. `nodeId` is a node of the open level. */
export function DataView({ nodeId }: { nodeId: string | null }) {
  const shown = useNodeData(nodeId);
  if (!nodeId || shown.status === 'none') return <div className="rs-dv rs-dv--empty"><p className="rs-dv__note">{NOTHING_SELECTED}</p></div>;
  if (shown.status === 'text') return <div className="rs-dv rs-dv--empty"><p className="rs-dv__note">{shown.text}</p></div>;
  const { points } = shown;
  const columns = dataColumns(points);
  return (
    <div className="rs-dv">
      <p className="rs-dv__header" aria-live="polite">{headerLine(shown.title, points, shown.source)}</p>
      {points.count === 0 ? <p className="rs-dv__note">There are no points yet.</p> : <Table key={nodeId} points={points} columns={columns} />}
    </div>
  );
}

/** The desktop panel body: follows the selected node, like the Inspector. */
export function DataPanel() {
  const sel = useEd((s) => s.selection);
  return <DataView nodeId={sel.length === 1 ? sel[0] : null} />;
}
