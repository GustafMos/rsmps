import { MOTION_PORT } from '../../engine/define';
import { canBePutInLiquid, hasModelOutput, liquidNodes, liquidOf, type LiquidMode } from '../../engine/lib/liquid-setup';
import { physicsOf } from '../../engine/lib/physics/objects';
import type { NodeInstance } from '../../engine/types';
import type { Registry } from '../../engine/define';
import { nodeDisplayName } from '../lib/nodeTitle';
import { useApp, useEd } from '../store/context';
import './physics.css';

const CHOICES: { id: 'off' | LiquidMode; label: string; title: string }[] = [
  { id: 'off', label: 'Not in liquid', title: 'The liquid ignores this object.' },
  { id: 'floats', label: 'Floats', title: 'It sits on the liquid and bobs with it.' },
  { id: 'sinks', label: 'Sinks', title: 'It drops through the liquid to the bottom.' },
  { id: 'around', label: 'Liquid flows around it', title: 'The object stays where it is and the liquid goes around it.' },
];

/**
 * "Put in liquid" in the inspector of every object a liquid can work with: one choice makes the wires (a floating thing in the
 * Liquid 3D and its Motion wire into this object, or this object's 3D Model into the liquid), in one undo step.
 */
export const canShowObjectLiquid = (node: NodeInstance, registry: Registry): boolean => canBePutInLiquid(node, registry);

export function ObjectLiquid({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const level = useEd((s) => s.level);
  if (!canShowObjectLiquid(node, ed.registry)) return null;
  const have = liquidOf(level, node.id);
  const liquids = liquidNodes(level);
  const name = (n: NodeInstance) => nodeDisplayName(n, ed.registry.get(n.type));
  const around = hasModelOutput(node, ed.registry);
  const physical = !!physicsOf(level, node.id);
  const otherDriver = !have && !physical && level.edges.some((e) => e.to.node === node.id && e.to.port === MOTION_PORT);
  const mode = have?.mode ?? 'off';
  const pick = (m: 'off' | LiquidMode) => {
    if (m !== mode) ed.setObjectLiquid(node.id, m, have?.liquid.id ?? null);
  };
  return (
    <div className="rs-insp__sec rs-objphys" data-object-liquid>
      <div className="rs-caps">Put in liquid</div>
      <div className="rs-objphys__seg rs-objphys__seg--grid" role="radiogroup" aria-label="Put in liquid">
        {CHOICES.filter((c) => c.id !== 'around' || around).map((c) => (
          <button key={c.id} role="radio" aria-checked={mode === c.id} className={`rs-btn${mode === c.id ? ' is-on' : ''}`} data-liquid-mode={c.id} title={c.title} disabled={otherDriver && (c.id === 'floats' || c.id === 'sinks')} onClick={() => pick(c.id)}>
            {c.label}
          </button>
        ))}
      </div>
      {liquids.length > 1 && (
        <label className="rs-objphys__water">
          <span>Which liquid</span>
          <select data-liquid-pick aria-label="Which liquid" value={have?.liquid.id ?? liquids[0].id} onChange={(e) => ed.setObjectLiquid(node.id, mode === 'off' ? 'floats' : mode, e.target.value)} title="Pick the Liquid 3D this object goes in.">
            {liquids.map((l) => (
              <option key={l.id} value={l.id}>{name(l)}</option>
            ))}
          </select>
        </label>
      )}
      {!have && !otherDriver && (
        <p className="rs-insp__hint">
          {liquids.length ? 'Choose Floats, Sinks or Flows around. It wires the object and the liquid together for you.' : 'Choose Floats, Sinks or Flows around. A Liquid 3D is added and wired for you.'}
          {physical ? ' This object is moved by Physics now: Floats and Sinks hand it over to the liquid.' : ''}
        </p>
      )}
      {otherDriver && <p className="rs-insp__hint">Another node already drives this object's Motion. Disconnect that wire first to let a liquid move it.</p>}
      {have && have.mode !== 'around' && <p className="rs-insp__hint">{have.mode === 'sinks' ? 'It is heavier than the liquid and sinks.' : 'It is lighter than the liquid and floats.'} It starts where you put it and drops in when you press play. Open the Liquid 3D to change the liquid. A bigger object needs more liquid (raise Amount).</p>}
      {have && have.mode === 'around' && <p className="rs-insp__hint">The liquid flows around this object. It does not move it: change its Move settings to push the liquid around.</p>}
      {have && (
        <div className="rs-objphys__driven">
          <span>In {name(have.liquid)}</span>
          <button className="rs-btn" data-open-liquid onClick={() => ed.select([have.liquid.id])} title={`Select ${name(have.liquid)}`}>
            Open the liquid
          </button>
        </div>
      )}
    </div>
  );
}

/** "Rain on it": one press sets up rain over this model (or every model of this 3D Scene). */
export function RainOnIt({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  return (
    <div className="rs-insp__sec" data-rain-on-it>
      <button className="rs-btn" data-rain-on onClick={() => void ed.rainOnIt(node.id)}>
        Rain on it
      </button>
      <p className="rs-insp__hint">Drops fall on {node.type === 'scene-3d' ? "this scene's models" : 'this model'} and run off it. Adds a Liquid 3D and wires everything for you.</p>
    </div>
  );
}
