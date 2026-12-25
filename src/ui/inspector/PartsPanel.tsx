/** "Parts" on a node that takes them: one button per part type. "+ Car" adds and wires it; a wired one selects its node (a numbered one adds more). */
import type { NodeInstance } from '../../engine/types';
import { partsOf } from '../../engine/lib/part';
import { frameGraph } from '../graph/gestures';
import { wiredPart, wiredParts } from '../lib/parts-setup';
import { useApp, useEd } from '../store/context';

/** `onPick`: after a part was added or picked, with its id (the phone's page sheet closes itself). */
export function PartsPanel({ node, onPick }: { node: NodeInstance; onPick?: (id: string) => void }) {
  const app = useApp();
  const { ed } = app;
  const level = useEd((s) => s.level);
  const parts = partsOf(ed.registry, node.type).filter((p) => wiredPart(level, node.id, p.id) || !p.partWhen || p.partWhen(node.params));
  if (!parts.length) return null;
  return (
    <div className="rs-insp__sec">
      <div className="rs-caps">Parts</div>
      <div className="rs-insp__actions rs-insp__parts">
        {parts.map((p) => {
          const wired = wiredParts(level, node.id, p.id);
          const [have] = wired;
          // a numbered part (Room Decor) can be added again and again; the button says how many there are
          const max = p.partSlots?.length;
          return have && !max ? (
            <button key={p.id} className="rs-btn is-on" title={`Select ${p.title}`} onClick={() => { ed.select([have.id]); onPick?.(have.id); }}>{p.partLabel}</button>
          ) : (
            <button key={p.id} className="rs-btn" title={p.description} disabled={!!max && wired.length >= max} onClick={() => { const id = ed.addPart(node.id, p.id); if (!id) return; frameGraph(app); if (onPick) { ed.select([id]); onPick(id); } }}>+ {p.partLabel}{max && wired.length ? ` · ${wired.length}` : ''}</button>
          );
        })}
      </div>
    </div>
  );
}
