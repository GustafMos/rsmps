import { defOf } from '../../engine/group';
import { pixelSizeSources, pixelSizeWire } from '../../engine/lib/art-pixel';
import type { AnyNodeDef, NodeInstance } from '../../engine/types';
import { nodeDisplayName } from '../lib/nodeTitle';
import { useApp, useEd } from '../store/context';

const OWN = '';
const OTHER = '__other';

/**
 * "Same pixel size as..." beside every setting that is the size of one art pixel (`artPixel`): pick Pixelate (or Mosaic) and a real wire is
 * made from its Pixel size output into this setting, in one undo step. "Own value" cuts the wire and keeps the number. Nothing is hidden:
 * the wire is on the graph like any other.
 */
export function PixelSizePick({ node, def, keyName }: { node: NodeInstance; def: AnyNodeDef; keyName: string }) {
  const { ed } = useApp();
  const level = useEd((s) => s.level);
  const sources = pixelSizeSources(level, ed.registry, node.id, keyName);
  const wire = pixelSizeWire(level, node.id, keyName);
  if (!sources.length && !wire) return null;
  const nameOf = (n: NodeInstance) => nodeDisplayName(n, defOf(ed.registry, n));
  const value = wire?.source ? wire.source : wire?.other ? OTHER : OWN;
  const current = wire?.source ? level.nodes.find((n) => n.id === wire.source) : undefined;
  const list = current && !sources.some((n) => n.id === current.id) ? [current, ...sources] : sources;
  return (
    <label className="rs-insp__pixpick" data-pixel-pick-row>
      <span>Same pixel size as…</span>
      <select
        data-pixel-pick
        aria-label={`Same pixel size as, for ${def.title}`}
        value={value}
        onChange={(e) => {
          const v = e.target.value;
          if (v === OTHER) return;
          ed.setPixelSizeSource(node.id, keyName, v === OWN ? null : v);
        }}
      >
        <option value={OWN}>Own value</option>
        {value === OTHER && <option value={OTHER}>A node you wired</option>}
        {list.map((n) => (
          <option key={n.id} value={n.id}>{nameOf(n)}</option>
        ))}
      </select>
    </label>
  );
}
