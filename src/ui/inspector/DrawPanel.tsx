import type { NodeInstance } from '../../engine/types';
import { Icon } from '../components/Icon';
import { useLayersUi } from '../layers-panel/layersStore';
import { showTab } from '../responsive/shellStore';
import { useViewportClass } from '../responsive/viewport';
import { useApp } from '../store/context';
import { drawTarget } from '../viewer/drawLogic';
import { setDraw } from '../viewer/drawStore';

/** A Draw node's strokes are made on the picture, not typed: a button that leads there, and how many there are. */
export function DrawPanel({ node, fullId }: { node: NodeInstance; fullId: string }) {
  const { ed } = useApp();
  const phone = useViewportClass() === 'phone';
  const inLayers = useLayersUi((s) => s.sheet);
  const items = node.params.items;
  const n = Array.isArray(items) ? items.length : null;
  const draw = () => {
    ed.select([node.id]);
    if (!drawTarget(ed.level, ed.registry, ed.state.path, [node.id], ed.state.viewedNodeId)?.on) ed.setViewed(fullId);
    setDraw({ tool: 'pen' });
    // (the Layers sheet already has the picture and the tools above it)
    if (phone && !inLayers) showTab('view');
  };
  return (
    <div className="rs-insp__sec">
      <div className="rs-insp__actions">
        <button className="rs-btn rs-btn--primary" onClick={draw}><Icon name="brush" /> Draw on the picture</button>
      </div>
      <p className="rs-insp__hint">{n === null ? 'Sample drawing: your first stroke replaces it.' : n ? `${n} stroke${n === 1 ? '' : 's'}` : 'Blank: nothing drawn yet.'}</p>
    </div>
  );
}
