import { thingRows } from '../../engine/lib/materials-things';
import { MAX_THINGS } from '../../engine/lib/mpm/things';
import { defOf } from '../../engine/group';
import type { NodeInstance } from '../../engine/types';
import { nodeDisplayName } from '../lib/nodeTitle';
import { useApp, useEd } from '../store/context';
import './physics.css';

/**
 * "Things in the way" on Simulate Materials: every 3D Object / 3D Model of this level with a tick that wires its 3D Model into this
 * simulation in ONE undo step (sand piles on it, liquid fills it, a moving one pushes). Unticking takes the wire out again.
 * It is an ordinary wire the user can see; the simulation meets only what is wired into it.
 */
export function SimThings({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const level = useEd((s) => s.level);
  const nameOf = (n: NodeInstance) => nodeDisplayName(n, defOf(ed.registry, n));
  const rows = thingRows(level, ed.registry, node.id);
  const on = rows.filter((r) => r.on);
  const free = rows.filter((r) => !r.on && r.can);
  return (
    <div className="rs-insp__sec rs-objar" data-sim-things>
      <div className="rs-caps">Things in the way</div>
      {rows.length ? (
        <>
          <p className="rs-insp__hint">Tick a 3D object to put it in the way. Sand piles on it, liquid fills a cup, and an object that moves pushes the material. Press play.</p>
          <div className="rs-insp__actions">
            <button className="rs-btn" data-things-all disabled={!free.length} title="Put every 3D object in the way." onClick={() => ed.setThingsInWay(node.id, free.map((r) => r.id), true)}>
              All
            </button>
            <button className="rs-btn" data-things-none disabled={!on.length} title="Take every object out of the way again." onClick={() => ed.setThingsInWay(node.id, on.map((r) => r.id), false)}>
              None
            </button>
          </div>
          <ul className="rs-objar__list" aria-label="Things in the way">
            <li className="rs-objar__head rs-objar__head--two" aria-hidden="true"><span>Object</span><span>In the way</span></li>
            {rows.map((r) => {
              const n = level.nodes.find((x) => x.id === r.id)!;
              return (
                <li key={r.id} className="rs-objar__item rs-objar__item--two" data-things-row={r.id} data-state={r.on ? 'yes' : 'no'}>
                  <button className="rs-objar__name" onClick={() => ed.select([r.id])} title="Select this object">{nameOf(n)}</button>
                  <input type="checkbox" role="switch" aria-label={`${nameOf(n)} is in the way`} data-things-tick={r.id} checked={r.on} disabled={!r.can} onChange={(e) => ed.setThingsInWay(node.id, [r.id], e.target.checked)} />
                </li>
              );
            })}
          </ul>
          {on.length > MAX_THINGS && <p className="rs-insp__hint">Only the first {MAX_THINGS} things are used.</p>}
        </>
      ) : (
        <p className="rs-insp__hint">No 3D objects yet. Add a 3D Object (a ball or a box is nice), then tick it here to put it in the way.</p>
      )}
    </div>
  );
}
