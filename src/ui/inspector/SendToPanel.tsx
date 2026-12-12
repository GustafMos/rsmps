import { useState } from 'react';
import { DESTINATION_KINDS, FORMAT_LABELS, IMAGE_FORMATS, VIDEO_FORMATS, kindLabel, newDestination, readDestinations, type Destination } from '../../engine/lib/output-destinations';
import type { NodeInstance } from '../../engine/types';
import { MenuPopup } from '../components/Menu';
import { Icon } from '../components/Icon';
import { useApp } from '../store/context';

/**
 * "Send to" list of the Output: row 1 is Save a file (the Output's own settings above), more rows make more files from the same
 * picture. Each row has a switch and only its own few settings. Everything is stored in the Output's `sendTo` param (one undo step per change).
 */
export function SendToPanel({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const rows = readDestinations(node.params);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const save = (next: Destination[]) => ed.setParam(node.id, 'sendTo', next);
  const patch = (id: string, p: Partial<Destination>) => save(rows.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const saveOn = node.params.enabled !== false;
  return (
    <div className="rs-insp__sec rs-sendto" data-sendto>
      <div className="rs-caps">Send to</div>
      <div className="rs-sendto__row" data-sendto-row="save">
        <input type="checkbox" role="switch" className="rs-sendto__sw" aria-label="Save a file" checked={saveOn} onChange={(e) => ed.setParam(node.id, 'enabled', e.target.checked)} />
        <span className="rs-sendto__name">Save a file</span>
        <span className="rs-sendto__what">settings above</span>
      </div>
      {rows.map((r) => {
        const isVideo = r.kind === 'video';
        const isStill = r.kind === 'image' || r.kind === 'sequence';
        return (
          <div key={r.id} className="rs-sendto__row" data-sendto-row={r.id}>
            <input type="checkbox" role="switch" className="rs-sendto__sw" aria-label={`Save a ${kindLabel(r.kind)}`} checked={r.on} onChange={(e) => patch(r.id, { on: e.target.checked })} />
            <span className="rs-sendto__name">{kindLabel(r.kind)}</span>
            {(isVideo || isStill) && (
              <select className="rs-select rs-sendto__fmt" aria-label={`${kindLabel(r.kind)} format`} value={r.format ?? (isVideo ? 'avc' : 'png')} onChange={(e) => patch(r.id, { format: e.target.value })}>
                {(isVideo ? VIDEO_FORMATS : IMAGE_FORMATS).map((f) => <option key={f} value={f}>{FORMAT_LABELS[f]}</option>)}
              </select>
            )}
            <input className="rs-input rs-sendto__file" aria-label={`${kindLabel(r.kind)} file name`} placeholder="Same file name" value={r.name ?? ''} onChange={(e) => patch(r.id, { name: e.target.value })} />
            <button className="rs-btn rs-btn--icon rs-btn--ghost" aria-label={`Remove ${kindLabel(r.kind)}`} title="Remove this row" onClick={() => save(rows.filter((x) => x.id !== r.id))}>
              <Icon name="trash" size={14} />
            </button>
          </div>
        );
      })}
      <button className="rs-btn" data-sendto-add onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setMenu({ x: b.left, y: b.bottom }); }}>
        <Icon name="plus" size={14} /> Add a destination
      </button>
      <p className="rs-insp__hint">Every row that is switched on makes its own file from the same picture when you press Export. Go live and the virtual camera are in the Stream and Virtual camera dialogs.</p>
      {menu && (
        <MenuPopup
          x={menu.x}
          y={menu.y}
          items={DESTINATION_KINDS.map((k) => ({ label: `${k.label} · ${k.hint}`, onClick: () => save([...rows, newDestination(k.kind, rows)]) }))}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
