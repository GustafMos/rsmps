import { defOf } from '../../engine/group';
import { sinksOf, waterRows } from '../../engine/lib/water-setup';
import type { NodeInstance } from '../../engine/types';
import { nodeDisplayName } from '../lib/nodeTitle';
import { useApp, useEd } from '../store/context';
import './physics.css';

/**
 * "Things in the water": every 3D Object of this level with a tick that drops it into this water in ONE undo step (it falls under Physics,
 * this water is wired into that Physics node, it is lifted above the surface and layered over the water). Unticking takes it out again.
 * Everything it does is an ordinary wire the user can see (lib/water-setup.ts).
 */
export function WaterObjects({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const level = useEd((s) => s.level);
  const nameOf = (n: NodeInstance) => nodeDisplayName(n, defOf(ed.registry, n));
  const rows = waterRows(level, ed.registry, node.id, nameOf);
  const mine = rows.filter((r) => r.state === 'yes').length;
  const free = rows.filter((r) => r.state === 'no').length;
  return (
    <div className="rs-insp__sec rs-objar" data-water-objects>
      <div className="rs-caps">Things in the water</div>
      {rows.length ? (
        <>
          <p className="rs-insp__hint">Tick an object to drop it in: it falls, splashes, sinks a little and floats, rocking with the waves. Press play.</p>
          <div className="rs-insp__actions">
            <button className="rs-btn" data-water-all disabled={!free} title="Drop every object that is not in water yet into this water." onClick={() => ed.setObjectWater(rows.filter((r) => r.state === 'no').map((r) => r.id), node.id)}>
              All
            </button>
            <button className="rs-btn" data-water-none disabled={!mine} title="Take every object out of this water again." onClick={() => ed.setObjectWater(rows.filter((r) => r.state === 'yes').map((r) => r.id), null)}>
              None
            </button>
          </div>
          <ul className="rs-objar__list" aria-label="Things in the water">
            <li className="rs-objar__head rs-objar__head--one" aria-hidden="true"><span>Object</span><span>Floats / sinks</span><span>In water</span></li>
            {rows.map((r) => {
              const n = level.nodes.find((x) => x.id === r.id)!;
              return (
                <li key={r.id} className="rs-objar__item rs-objar__item--one" data-water-row={r.id} data-state={r.state}>
                  <button className="rs-objar__name" onClick={() => ed.select([r.id])} title="Select this object">{nameOf(n)}</button>
                  <select className="rs-objar__fs" data-water-sinks={r.id} aria-label={`${nameOf(n)} floats or sinks`} disabled={r.state !== 'yes'} value={sinksOf(level, r.id) ? 'sinks' : 'floats'} onChange={(e) => ed.setObjectSinks(r.id, e.target.value === 'sinks')} title="Floats stays on top of the water. Sinks goes down to the bottom.">
                    <option value="floats">Floats</option>
                    <option value="sinks">Sinks</option>
                  </select>
                  <input type="checkbox" role="switch" aria-label={`${nameOf(n)} is in the water`} data-water-tick={r.id} checked={r.state === 'yes'} onChange={(e) => ed.setObjectWater(r.id, e.target.checked ? node.id : null)} />
                  {r.state === 'other' && (
                    <button className="rs-objar__note rs-objar__switch" data-water-switch={r.id} onClick={() => ed.setObjectWater(r.id, node.id)} title="Move this object into this water instead">
                      {r.other ? `now in ${r.other}: tap to switch` : 'in another water: tap to switch'}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="rs-insp__hint">No 3D objects yet. Add a 3D Object (a ball is nice), then tick it here to drop it into the water.</p>
      )}
    </div>
  );
}
