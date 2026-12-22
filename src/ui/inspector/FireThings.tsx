import { defOf } from '../../engine/group';
import { fireSceneOf, fireThingRows, setFireThing } from '../../engine/lib/fire-things-setup';
import type { NodeInstance } from '../../engine/types';
import { frameGraph } from '../graph/gestures';
import { nodeDisplayName } from '../lib/nodeTitle';
import { useApp, useEd } from '../store/context';
import './physics.css';

/**
 * "Things in the fire / blast": the 3D objects in the same 3D Scene as this Smoke & Fire 3D or Explosion 3D, each with a switch. Ticking one
 * makes a real wire (its 3D Model into the node's `things` input) in one undo step, and the smoke and flames flow round it (lib/fire-things-setup.ts).
 */
export function FireThings({ node }: { node: NodeInstance }) {
  const app = useApp();
  const ed = app.ed;
  const level = useEd((s) => s.level);
  const nameOf = (n: NodeInstance) => nodeDisplayName(n, defOf(ed.registry, n));
  const inScene = !!fireSceneOf(level, node.id);
  const blast = node.type === 'explosion-3d';
  const gas = blast ? 'blast' : 'fire';
  const title = `Things in the ${gas}`;
  const rows = fireThingRows(level, ed.registry, node.id);
  const tick = (objId: string, on: boolean) => ed.editLevel((g) => setFireThing(g, ed.registry, node.id, objId, on));
  return (
    <div className="rs-insp__sec rs-objar" data-fire-things>
      <div className="rs-caps">{title}</div>
      {!inScene ? (
        <>
          <p className="rs-insp__hint">Put the {gas} in a 3D Scene first. The objects of that scene then show up here.</p>
          <button className="rs-btn" data-put-in-scene onClick={() => { if (ed.putInScene(node.id)) frameGraph(app); }}>
            Put in a 3D Scene
          </button>
        </>
      ) : rows.length ? (
        <>
          <p className="rs-insp__hint">Tick a solid object near the {gas}: the smoke and flames flow round it instead of through it.</p>
          <ul className="rs-objar__list" aria-label={title}>
            {rows.map((r) => {
              const n = level.nodes.find((x) => x.id === r.id)!;
              return (
                <li key={r.id} className="rs-objar__item rs-objar__item--two" data-fire-thing-row={r.id} data-state={r.state}>
                  <button className="rs-objar__name" onClick={() => ed.select([r.id])} title="Select this object">{nameOf(n)}</button>
                  <input type="checkbox" role="switch" aria-label={`${nameOf(n)} is in the ${gas}`} data-fire-thing-tick={r.id} checked={r.state === 'yes'} onChange={(e) => tick(r.id, e.target.checked)} />
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="rs-insp__hint">No 3D objects in this scene yet. Add a 3D Object (a ball is nice) and put it in the same 3D Scene, then tick it here.</p>
      )}
    </div>
  );
}
