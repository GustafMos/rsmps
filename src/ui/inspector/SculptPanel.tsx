import { validStrokes } from '../../engine/lib/sculpt';
import type { NodeInstance } from '../../engine/types';
import { useApp } from '../store/context';

/** Inspector section of Sculpt 3D: how many strokes the clay has, Undo stroke and Clear all (each is one undo step of the whole project too). */
export function SculptPanel({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const strokes = validStrokes(node.params.strokes);
  const n = strokes.length;
  return (
    <div className="rs-insp__sec" data-sculpt-panel>
      <div className="rs-caps">Your sculpt</div>
      <p className="rs-insp__hint" role="status">
        {n === 0 ? 'Nothing sculpted yet. Select this node, then drag on the picture.' : `${n} ${n === 1 ? 'stroke' : 'strokes'} so far.`}
      </p>
      <div className="rs-insp__actions">
        <button className="rs-btn" disabled={!n} title="Takes back the last stroke" onClick={() => ed.setParams(node.id, { strokes: strokes.slice(0, -1) }, `sculpt:undo:${Date.now()}`)}>Undo stroke</button>
        <button className="rs-btn" disabled={!n} title="Throws away every stroke and gives you the plain model back. You can undo it." onClick={() => ed.setParams(node.id, { strokes: [] }, `sculpt:clear:${Date.now()}`)}>Clear all</button>
      </div>
      <p className="rs-insp__hint">Drag on the picture to sculpt. Press Move view on the picture to turn the clay around. Changing Detail keeps your strokes.</p>
    </div>
  );
}
