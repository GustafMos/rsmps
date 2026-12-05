import { MOTION_PORT } from '../../engine/define';
import { canBePhysical, colliderFor, objectArTodo, physicsOf } from '../../engine/lib/physics/objects';
import { normalizeBodies } from '../../engine/lib/physics/sim';
import { waterNodes, waterOf } from '../../engine/lib/water-setup';
import { liquidOf } from '../../engine/lib/liquid-setup';
import type { BodyShape } from '../../engine/lib/physics/types';
import type { NodeInstance } from '../../engine/types';
import type { Registry } from '../../engine/define';
import { NumberField } from '../components/NumberField';
import { nodeDisplayName } from '../lib/nodeTitle';
import { useApp, useEd } from '../store/context';
import './physics.css';

const MODES = [
  { id: 'off', label: 'Off', title: 'This object is not moved by physics.' },
  { id: 'falls', label: 'Falls', title: 'It falls, bounces and lands on the floor.' },
  { id: 'fixed', label: 'Stays put', title: 'It stays where it is, and the things that fall hit it.' },
] as const;

const SHAPES: { value: BodyShape; label: string }[] = [
  { value: 'sphere', label: 'Ball' },
  { value: 'box', label: 'Box' },
  { value: 'capsule', label: 'Capsule' },
  { value: 'cylinder', label: 'Cylinder' },
];

/**
 * "Physics" section in the inspector of every node physics can move (the ones with the standard Move / Rotate settings).
 * One choice sets everything up: the Physics node, a body shaped like this object, and ONE wire (see lib/physics/objects.ts).
 */
export const canShowObjectPhysics = (node: NodeInstance, registry: Registry): boolean => canBePhysical(node, registry);

export function ObjectPhysics({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const level = useEd((s) => s.level);
  if (!canShowObjectPhysics(node, ed.registry)) return null;
  const have = physicsOf(level, node.id);
  const body = have ? normalizeBodies(have.phys.params.bodies)[have.index] : undefined;
  const inLiquid = !have && liquidOf(level, node.id)?.mode !== undefined && liquidOf(level, node.id)!.mode !== 'around';
  const otherDriver = !have && level.edges.some((e) => e.to.node === node.id && e.to.port === MOTION_PORT);
  const mode = !have || !body ? 'off' : body.kind === 'fixed' ? 'fixed' : 'falls';
  const pick = (m: 'off' | 'falls' | 'fixed') => {
    if (m !== mode) ed.setObjectPhysics(node.id, m);
  };
  const note = body && have ? colliderFor(node).note : null;
  const arTodo = have ? objectArTodo(level, ed.registry, node.id) : null;
  const physName = have ? nodeDisplayName(have.phys, ed.registry.get(have.phys.type)) : '';
  const waters = waterNodes(level);
  const inWater = have ? waterOf(level, node.id) : null;
  const waterName = (n: NodeInstance) => nodeDisplayName(n, ed.registry.get(n.type));
  const set = (patch: Parameters<typeof ed.setBody>[2]) => {
    if (have) ed.setBody(have.phys.id, have.index, patch);
  };
  const canWater = !otherDriver && node.type === 'object-3d' && !!ed.registry.get('water-surface');
  return (
    <div className="rs-insp__sec rs-objphys" data-object-physics>
      {canWater && (
        <div className="rs-objphys__putwater" data-put-in-water-box>
          <div className="rs-caps">Water</div>
          {!inWater ? (
            <>
              <button className="rs-btn rs-btn--primary" data-put-in-water title="Adds a Water Surface if there is none, and drops this object in: it splashes and floats. Everything is wired for you." onClick={() => ed.putObjectInWater(node.id)}>
                Put in water
              </button>
              <p className="rs-insp__hint">One tap: adds water if you have none, and drops this object in. Press play to see the splash.</p>
            </>
          ) : (
            <>
              <label className="rs-objphys__water">
                <span>In the water it</span>
                <select data-object-sinks-top aria-label="Floats or sinks" value={body?.sinks ? 'sinks' : 'floats'} onChange={(e) => ed.setObjectSinks(node.id, e.target.value === 'sinks')} title="Floats stays on top of the water. Sinks goes down to the bottom.">
                  <option value="floats">Floats</option>
                  <option value="sinks">Sinks</option>
                </select>
              </label>
              <div className="rs-insp__actions">
                <button className="rs-btn" data-take-out-of-water title="Takes this object out of the water (and out of physics)." onClick={() => ed.setObjectWater(node.id, null)}>
                  Take out of water
                </button>
                <button className="rs-btn" data-open-water onClick={() => ed.select([inWater.id])} title="Select the water to change its waves and look.">
                  Open the water
                </button>
              </div>
            </>
          )}
        </div>
      )}
      <div className="rs-caps">Physics</div>
      <div className="rs-objphys__seg" role="radiogroup" aria-label="Physics for this object">
        {MODES.map((m) => (
          <button key={m.id} role="radio" aria-checked={mode === m.id} className={`rs-btn${mode === m.id ? ' is-on' : ''}`} data-physics-mode={m.id} title={m.title} disabled={otherDriver} onClick={() => pick(m.id)}>
            {m.label}
          </button>
        ))}
      </div>
      {waters.length > 0 && !otherDriver && (
        <label className="rs-objphys__water">
          <span>Drop into water</span>
          <select data-drop-water aria-label="Drop into water" value={inWater?.id ?? ''} onChange={(e) => (e.target.value ? ed.setObjectWater(node.id, e.target.value) : ed.cutObjectWater(node.id))} title="It falls into that water, splashes and floats. This wires the water in for you.">
            <option value="">Not in water</option>
            {waters.map((w) => (
              <option key={w.id} value={w.id}>{waterName(w)}</option>
            ))}
          </select>
        </label>
      )}
      {inLiquid && <p className="rs-insp__hint">A liquid moves this object now (see Put in liquid below). Choose Not in liquid there to use Physics instead.</p>}
      {otherDriver && !inLiquid && <p className="rs-insp__hint">Another node already drives this object's Motion, so physics cannot move it. Disconnect that wire first.</p>}
      {!have && !otherDriver && !inLiquid && <p className="rs-insp__hint">Choose Falls to let it fall and land on a floor, or Stays put so that other things hit it. Everything is set up for you.</p>}
      {have && body && (
        <>
          <p className="rs-insp__hint">
            {mode === 'fixed' ? 'It stays where it is; things that fall hit it.' : 'It falls from where it is now. Press play to watch.'} Drag it on the picture at the start to change where it starts.
          </p>
          <div className="rs-objphys__fields">
            <NumberField large label="Bounciness" min={0} max={1.5} softMax={1} step={0.05} value={body.bounce} defaultValue={0.5} onChange={(v) => set({ bounce: v })} />
            <NumberField large label="Grip" min={0} max={5} softMax={2} step={0.05} value={body.friction} defaultValue={0.6} onChange={(v) => set({ friction: v })} />
            <NumberField large label="Weight" min={0.001} max={100000} softMax={100} step={0.1} value={body.mass} defaultValue={1} onChange={(v) => set({ mass: v })} />
          </div>
          {arTodo && (
            <div className="rs-objphys__todo" data-ar-todo>
              <p className="rs-insp__hint">To do: this graph has an AR camera that this object does not use, so it floats in front of the phone instead of standing on the real floor.</p>
              <button className="rs-btn rs-btn--primary" data-use-ar onClick={() => ed.useArCameraForPhysics(arTodo.phys.id)} title="Wires the World AR Camera into the Physics node. The object is then drawn with that camera and lands on the real floor.">
                Use the AR camera
              </button>
            </div>
          )}
          <div className="rs-insp__actions">
            <button className="rs-btn" data-physics-start-here title="Use where this object is now (its Move and Rotate) as the place it starts." onClick={() => ed.startPhysicsHere(node.id)}>
              Start here
            </button>
          </div>
          <details className="rs-objphys__shape">
            <summary>Shape used for bumping: {SHAPES.find((s) => s.value === body.shape)?.label ?? body.shape}</summary>
            {note && <p className="rs-insp__hint">{note}</p>}
            <div className="rs-objphys__row">
              <select aria-label="Shape used for bumping" value={body.shape} onChange={(e) => set({ shape: e.target.value as BodyShape })}>
                {SHAPES.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
              <button className="rs-btn" title="Take the shape and size from this object again." onClick={() => set(colliderFor(node).spec)}>
                Match the object
              </button>
            </div>
            <div className="rs-objphys__fields">
              {(body.shape === 'box' ? ['Width', 'Height', 'Depth'] : body.shape === 'sphere' ? ['Radius'] : ['Radius', 'Height']).map((title, i) => (
                <NumberField key={title} large label={title} min={0.01} max={100} step={0.05} value={body.size[i]} onChange={(v) => set({ size: body.size.map((o, j) => (j === i ? Math.max(0.01, v) : o)) as [number, number, number] })} />
              ))}
            </div>
          </details>
          <div className="rs-objphys__driven">
            <span>Driven by Physics</span>
            <button className="rs-btn" data-open-physics onClick={() => ed.select([have.phys.id])} title={`Select ${physName}`}>
              Open physics settings
            </button>
          </div>
        </>
      )}
    </div>
  );
}
