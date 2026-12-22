import { presetKindOf, presetMark } from '../../engine/presets';
import type { NodeInstance } from '../../engine/types';
import { Icon } from '../components/Icon';
import { useApp } from '../store/context';

/** "Presets" (swap for another of the same kind) and, on a placed preset, "Place on node graph" (open the nodes it is made of). */
export function PresetActions({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const kind = presetKindOf(node);
  if (!kind) return null;
  return (
    <div className="rs-insp__actions">
      <button className="rs-btn" data-testid="preset-browse" onClick={() => ed.openPresets({ kind, nodeId: node.id })}>
        <Icon name="palette" /> Presets
      </button>
      {presetMark(node) && (
        <button className="rs-btn" data-testid="preset-place" onClick={() => ed.enterGroup(node.id)} title="Open the nodes it is made of, to edit them">
          <Icon name="stack" /> Place on node graph
        </button>
      )}
    </div>
  );
}
