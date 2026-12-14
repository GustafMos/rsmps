import type { NodeInstance } from '../../engine/types';
import { MAX_FREEZES, momentsOf } from '../../engine/nodes/points/freeze-to-points.node';
import { Icon } from '../components/Icon';
import { useApp } from '../store/context';
import './freeze-moments.css';

/** "1.04 s", "12 s" is never shortened: always seconds with two decimals, so two chips never read the same. */
export const momentLabel = (s: number): string => `${s.toFixed(2)} s`;

/** The moments after pressing Freeze now at `at` seconds (null = that moment is already there or the list is full). Pure (tested). */
export function withMoment(list: readonly number[], at: number): number[] | null {
  const t = Math.max(0, Math.round(at * 100) / 100);
  if (list.some((m) => Math.abs(m - t) < 0.005) || list.length >= MAX_FREEZES) return null;
  return momentsOf([...list, t]);
}

/**
 * Freeze into Points: the big Freeze now button and one chip per freeze. Pressing the button adds the moment the play-head is on; a chip
 * jumps the play-head to its moment, its x removes it. Each change writes the whole list in one undo step.
 */
export function FreezeMoments({ node }: { node: NodeInstance }) {
  const { ed, io } = useApp();
  const list = momentsOf(node.params.moments ?? [0]);
  const write = (next: number[]) => ed.setParam(node.id, 'moments', next);
  const press = () => {
    const next = withMoment(list, io.player.getState().seconds);
    if (!next) {
      ed.toast(list.length >= MAX_FREEZES ? `That is the most freezes one node keeps (${MAX_FREEZES}). Remove one first.` : 'This moment is already frozen. Move the play-head, then press again.', 'info');
      return;
    }
    write(next);
  };
  return (
    <div className="rs-insp__sec rs-freeze">
      <button className="rs-btn rs-btn--primary rs-freeze__go" onClick={press}>Freeze now</button>
      <p className="rs-insp__hint">Move the play-head to the moment you want, then press. Each press keeps what is there as cubes.</p>
      {list.length ? (
        <ul className="rs-freeze__chips" aria-label="Frozen moments">
          {list.map((m) => (
            <li key={m} className="rs-freeze__chip">
              <button className="rs-freeze__time" onClick={() => io.player.seek(m)} title="Go to this moment">{momentLabel(m)}</button>
              <button className="rs-freeze__x" onClick={() => write(list.filter((v) => v !== m))} title="Remove this freeze" aria-label={`Remove the freeze at ${momentLabel(m)}`}>
                <Icon name="close" size={12} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rs-insp__hint">Nothing frozen yet.</p>
      )}
    </div>
  );
}
