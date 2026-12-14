import { useEffect, useState, useSyncExternalStore } from 'react';
import { FIND_OBJECTS_MODEL, shapesModelPublished } from '../../engine/lib/find-objects-bridge';
import { KNOWN_NAMES, parseLookFor } from '../../engine/lib/find-objects-math';
import { modelStore } from '../../io/models';
import type { NodeInstance } from '../../engine/types';
import { useApp } from '../store/context';

const MB = 1024 * 1024;
/** The names offered as taps (the finder knows 80; these are the common ones). */
const COMMON = ['person', 'cup', 'bowl', 'bottle', 'chair', 'dog', 'cat', 'banana', 'apple', 'laptop', 'book', 'car'].filter((n) => KNOWN_NAMES.includes(n));

/** The one button of Find Objects: nothing is fetched until it is pressed. Pure text helpers are tested through the node. */
export function FindObjectsPanel({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const store = modelStore();
  useSyncExternalStore((fn) => store.subscribe(fn), () => store.version);
  const published = shapesModelPublished();
  const id = FIND_OBJECTS_MODEL.id;
  useEffect(() => {
    if (published) void store.refresh(id);
  }, [store, id, published]);
  const [note, setNote] = useState<string | null>(null);
  const st = published ? store.status(id) : ({ state: 'absent' } as const);
  const busy = st.state === 'downloading';
  const ready = st.state === 'ready';
  const names = parseLookFor(String(node.params.lookFor ?? ''));
  const toggle = (n: string) => ed.setParams(node.id, { lookFor: (names.includes(n) ? names.filter((x) => x !== n) : [...names, n]).join(', ') });

  const press = () => {
    setNote(null);
    void store.download(id);
  };

  return (
    <>
      {!published ? (
        <div className="rs-insp__sec">
          <div className="rs-caps">Outlines</div>
          <div className="rs-bake__state" role="status">Boxes for now. Outlines come in a later version.</div>
        </div>
      ) : (
      <div className="rs-insp__sec rs-process">
        <div className="rs-caps">Outlines</div>
        <div className="rs-bake__state" role="status">
          {ready
            ? 'Shapes model is on this computer: things get their real outline.'
            : busy && st.state === 'downloading'
              ? `Downloading the shapes model… ${(st.received / MB).toFixed(0)} of ${(st.total / MB).toFixed(0)} MB`
              : `Boxes only. For real outlines get the shapes model (${FIND_OBJECTS_MODEL.sizeLabel}, once).`}
        </div>
        {busy && st.state === 'downloading' && (
          <div className="rs-dlg__progress">
            <div className="rs-dlg__bar"><div style={{ width: `${Math.min(100, (st.received / Math.max(1, st.total)) * 100)}%` }} /></div>
          </div>
        )}
        {st.state === 'failed' && <p className="rs-addon__err" role="alert">{st.error}</p>}
        {note && <p className="rs-insp__hint" role="status">{note}</p>}
        <div className="rs-insp__actions">
          {busy ? (
            <button className="rs-btn" onClick={() => store.cancel(id)}>Cancel</button>
          ) : ready ? (
            <button className="rs-btn" onClick={() => void store.remove(id)}>Remove shapes model</button>
          ) : (
            <button className="rs-btn rs-btn--primary" onClick={press}>{st.state === 'failed' ? 'Try again' : 'Get shapes model'}</button>
          )}
        </div>
        <p className="rs-insp__hint">
          Nothing is downloaded until you press the button. The model knows 80 everyday kinds of things (person, cup, bowl, bottle, chair, dog...). It runs on your own computer; nothing is uploaded.
        </p>
      </div>
      )}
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
