import { canDrawOnScope, outlinesOf } from '../../engine/lib/scope-setup';
import type { NodeInstance } from '../../engine/types';
import type { Registry } from '../../engine/define';
import { useApp, useEd } from '../store/context';
import './physics.css';

/**
 * "Oscilloscope" section in the inspector of a 3D Object, Shape and Text: one button that wires the object's outlines to a sound, an
 * Oscilloscope and an Audio Out (real wires, one undo step). Like Show in AR it is an action panel, not a setting of the node.
 */
export const canShowObjectScope = (node: NodeInstance, registry: Registry): boolean => canDrawOnScope(node, registry);

export function ObjectScope({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const level = useEd((s) => s.level);
  if (!canShowObjectScope(node, ed.registry)) return null;
  const have = outlinesOf(level, node.id);
  return (
    <div className="rs-insp__sec rs-objphys" data-object-scope>
      <div className="rs-caps">Oscilloscope</div>
      <div className="rs-insp__actions">
        <button className="rs-btn rs-btn--primary" data-draw-on-scope onClick={() => ed.drawOnScope(node.id)} title="Turns the outlines of this picture into a sound and wires it to an Oscilloscope and to the speakers.">
          {have ? 'Show on oscilloscope' : 'Draw on oscilloscope'}
        </button>
      </div>
      <p className="rs-insp__hint">
        {have
          ? 'Its outlines already play as a sound. Press Play to see them drawn and hear them.'
          : 'Turns the outlines of this picture into a sound that draws them on an oscilloscope. It adds the nodes and wires them for you. Then press Play.'}
      </p>
    </div>
  );
}
