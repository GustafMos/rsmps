import { useState } from 'react';
import { PRESET_KINDS, searchPresets, type NodePresetDef } from '../../engine/presets';
import { Icon } from '../components/Icon';
import { useApp, useEd } from '../store/context';
import { Dialog } from './Dialog';
import './node-presets.css';

/** The Presets browser: search and a grid of pictures. Tapping one swaps (or adds) the node. */
export function NodePresetsDialog() {
  const { ed } = useApp();
  const browse = useEd((s) => s.presetBrowse);
  const [query, setQuery] = useState('');
  if (!browse) return null;
  const list = searchPresets(query, browse.kind);
  return (
    <Dialog title={PRESET_KINDS[browse.kind]?.menu ?? 'Presets'} width={760} onClose={() => ed.openDialog(null)}>
      <input
        className="rs-input rs-npre__search"
        type="search"
        // a phone's keyboard would cover half the pictures
        autoFocus={!matchMedia('(pointer: coarse)').matches}
        placeholder="Search: wood, metal, wet…"
        aria-label="Search presets"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter' && list[0]) ed.pickPreset(list[0].id);
          if (e.key === 'Escape') ed.openDialog(null);
        }}
      />
      {!list.length && <p className="rs-insp__hint">Nothing matches "{query}".</p>}
      <div className="rs-npre__grid">
        {list.map((p) => (
          <button key={p.id} className="rs-npre__item" data-preset={p.id} title={p.description} onClick={() => ed.pickPreset(p.id)}>
            <Thumb preset={p} />
            <span className="rs-npre__name">{p.title}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

function Thumb({ preset }: { preset: NodePresetDef }) {
  const [missing, setMissing] = useState(false);
  if (missing) return <span className="rs-npre__pic"><Icon name="palette" size={24} /></span>;
  return <img className="rs-npre__pic" loading="lazy" alt="" src={`${import.meta.env.BASE_URL}presets/${preset.kind}/${preset.id}.webp`} onError={() => setMissing(true)} />;
}
