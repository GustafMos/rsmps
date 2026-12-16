import { projectorSummary, readProjectorPoints } from '../../engine/nodes/generate/projector-camera.node';
import type { NodeInstance } from '../../engine/types';
import { Icon } from '../components/Icon';
import { CheckField } from '../components/fields';
import { useApp, useEd } from '../store/context';
import { errorPx, worstPoint } from '../viewer/projectorView';
import { useProjectorPicks } from '../viewer/projectorPicks';
import './surfaces-panel.css';

/**
 * The matched points of a Projector Camera: one row per point (number, its error in pixels once solved, on / off, delete), tap a row to select
 * the point. Stored in the node's `points` setting (one undo step per change); the selected point is the node's `selected` setting (no undo step).
 */
export function ProjectorPointsPanel({ node, wired }: { node: NodeInstance; wired: ReadonlySet<string> }) {
  const { ed } = useApp();
  const params = useEd((s) => s.level.nodes.find((n) => n.id === node.id)?.params) ?? node.params;
  const picks = useProjectorPicks(node.id);
  const list = readProjectorPoints(params.points);
  const selId = String(params.selected ?? '');
  const write = (next: typeof list) => ed.setParam(node.id, 'points', next.map((p) => ({ id: p.id, p: p.p, a: p.a, on: p.on !== false })));
  const errs = (picks?.errors ?? []).map((e) => errorPx(e, picks?.width ?? 1920));
  const usableIdx = (id: string) => list.filter((p) => p.on !== false).findIndex((p) => p.id === id);
  const worst = worstPoint(!!picks?.solved, picks?.rms ?? 0, errs);
  const summary = projectorSummary({ points: params.points, shiftX: Number(params.shiftX) || 0, shiftY: Number(params.shiftY) || 0, fov: Number(params.fov) || 30 }, wired);
  const clear = async () => {
    if (await ed.ask({ title: 'Clear all points?', text: `Removes the ${list.length} point${list.length === 1 ? '' : 's'} of this Projector Camera. Undo brings them back.`, ok: 'Clear all points', cancel: 'Keep them' })) write([]);
  };
  return (
    <div className="rs-insp__sec rs-surf" data-points-panel>
      <div className="rs-caps">Points</div>
      <p className="rs-insp__hint" role="status" data-points-status>{summary}</p>
      {list.length === 0 ? (
        <p className="rs-insp__hint" data-points-empty>No points yet. In the picture, tap a corner of the model.</p>
      ) : (
        <ol className="rs-surf__list" aria-label="Points">
          {list.map((p, i) => {
            const k = usableIdx(p.id);
            const err = k >= 0 && picks?.solved && k < errs.length ? errs[k] : null;
            return (
              <li key={p.id} className={`rs-surf__row${p.id === selId ? ' is-sel' : ''}`} data-point-row={p.id}>
                <CheckField value={p.on !== false} onChange={(v) => write(list.map((q) => (q.id === p.id ? { ...q, on: v } : q)))} title={p.on !== false ? 'Used: tap to leave this point out' : 'Left out: tap to use this point'} />
                <button className="rs-surf__pick" title="Select this point" onClick={() => ed.selectProjectorPoint(node.id, p.id)}>
                  <span className="rs-surf__num">{i + 1}</span>
                  <span className="rs-surf__label">{err === null ? (p.on === false ? 'Left out' : 'Point') : `${err.toFixed(1)} px`}{k >= 0 && k === worst ? ' · worst' : ''}</span>
                </button>
                <button className="rs-btn rs-btn--ghost rs-surf__btn" aria-label={`Delete point ${i + 1}`} title="Delete this point" onClick={() => write(list.filter((q) => q.id !== p.id))}><Icon name="trash" size={14} /></button>
              </li>
            );
          })}
        </ol>
      )}
      {list.length > 0 && <button className="rs-btn" data-clear-points onClick={clear}>Clear all points</button>}
    </div>
  );
}
