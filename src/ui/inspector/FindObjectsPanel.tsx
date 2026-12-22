import { KNOWN_NAMES, parseLookFor } from '../../engine/lib/find-objects-math';
import type { NodeInstance } from '../../engine/types';
import { useApp } from '../store/context';

/** The names offered as taps (the finder knows 80; these are the common ones). */
const COMMON = ['person', 'cup', 'bowl', 'bottle', 'chair', 'dog', 'cat', 'banana', 'apple', 'laptop', 'book', 'car'].filter((n) => KNOWN_NAMES.includes(n));

/** The side panel of Object Detection: tap the names to look for. (The outline model ships with the app; there is nothing to get.) */
export function FindObjectsPanel({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const names = parseLookFor(String(node.params.lookFor ?? ''));
  const toggle = (n: string) => ed.setParams(node.id, { lookFor: (names.includes(n) ? names.filter((x) => x !== n) : [...names, n]).join(', ') });

  return (
    <>
      <div className="rs-insp__sec">
        <div className="rs-caps">Look for</div>
        <div className="rs-chips" role="group" aria-label="Names to look for">
          {COMMON.map((n) => (
            <button key={n} className={`rs-btn${names.includes(n) ? ' rs-btn--primary' : ''}`} aria-pressed={names.includes(n)} onClick={() => toggle(n)}>{n}</button>
          ))}
        </div>
        <p className="rs-insp__hint">{names.length ? 'Only these are kept. Tap a name again to stop looking for it.' : 'Nothing picked: everything it knows is kept. Tap names to keep only those.'}</p>
      </div>
    </>
  );
}
