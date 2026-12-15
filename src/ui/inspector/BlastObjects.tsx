import { defOf } from '../../engine/group';
import { blastRows, setBlastObject } from '../../engine/lib/blast-setup';
import type { NodeInstance } from '../../engine/types';
import { nodeDisplayName } from '../lib/nodeTitle';
import { useApp, useEd } from '../store/context';
import './physics.css';

/**
 * "Blows these away": every 3D Object of this level with a switch. Ticking one makes it fall under Physics and wires this explosion's Blast
 * into that Physics node, in ONE undo step: when the explosion goes off, the objects near it fly away. Unticking takes the object out again.
 * Everything it does is an ordinary wire the user can see (lib/blast-setup.ts).
 */
export function BlastObjects({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const level = useEd((s) => s.level);
  const nameOf = (n: NodeInstance) => nodeDisplayName(n, defOf(ed.registry, n));
  const rows = blastRows(level, ed.registry, node.id, nameOf);
  const tick = (objId: string, on: boolean) => {
    try {
      ed.editLevel((g) => setBlastObject(g, ed.registry, node.id, objId, on));
    } catch (err) {
      ed.toast(err instanceof Error ? err.message : 'Could not do that.', 'error');
    }
  };
  return (
    <div className="rs-insp__sec rs-objar" data-blast-objects>
      <div className="rs-caps">Blows these away</div>
      {rows.length ? (
        <>
          <p className="rs-insp__hint">Tick an object near the explosion: it falls under Physics and flies off when the blast goes off. Press play.</p>
          <ul className="rs-objar__list" aria-label="Blows these away">
            {rows.map((r) => {
              const n = level.nodes.find((x) => x.id === r.id)!;
              return (
                <li key={r.id} className="rs-objar__item rs-objar__item--two" data-blast-row={r.id} data-state={r.state}>
                  <button className="rs-objar__name" onClick={() => ed.select([r.id])} title="Select this object">{nameOf(n)}</button>
                  <input type="checkbox" role="switch" aria-label={`${nameOf(n)} is blown away`} data-blast-tick={r.id} checked={r.state === 'yes'} onChange={(e) => tick(r.id, e.target.checked)} />
                  {r.state === 'other' && (
                    <button className="rs-objar__note rs-objar__switch" data-blast-switch={r.id} onClick={() => tick(r.id, true)} title="Blow this object away with this explosion instead">
                      {r.other ? `in another blast (${r.other}): tap to switch` : 'in another blast: tap to switch'}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="rs-insp__hint">No 3D objects yet. Add a 3D Object (a ball is nice), then tick it here to blow it away.</p>
      )}
    </div>
  );
}
