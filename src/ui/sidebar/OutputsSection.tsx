import { Fragment, useState } from 'react';
import { KIND_SHORT, describeOutput, hasKind, kindOptions } from '../lib/outputInfo';
import { exportCount, outputNodes } from '../../engine/graph';
import { MenuPopup, type MenuItem } from '../components/Menu';
import { frameSize, hasFrameParams } from '../viewer/FrameControl';
import { nodeColor } from '../lib/family';
import { isLiveKind, kindLabel, readDestinations } from '../../engine/lib/output-destinations';
import { Icon } from '../components/Icon';
import { PanelHeader } from '../panels/PanelHeader';
import { useApp, useDefs, useEd, usePlayer } from '../store/context';
import { shallowArrayEqual } from '../store/createStore';
import { resolveActiveOutput } from '../store/editor';

/** The Outputs list. `stacked`: inside a column or window frame (fills it); otherwise a section under the media panel (phone). */
export function OutputsSection({ stacked = false }: { stacked?: boolean } = {}) {
  const { ed, io } = useApp();
  useDefs();
  const ids = useEd((s) => outputNodes(s.graph, io.registry).map((n) => n.id), shallowArrayEqual);
  const nodes = useEd((s) => s.graph.nodes);
  const sel = useEd((s) => s.selection);
  const viewed = useEd((s) => s.viewedNodeId);
  const active = useEd((s) => resolveActiveOutput(s, io.registry));
  const enabledCount = useEd((s) => exportCount(s.graph, io.registry));
  const project = useEd((s) => s.graph.project);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const isAudioOut = (id: string) => {
    const n = ed.state.graph.nodes.find((x) => x.id === id);
    const d = n && io.registry.get(n.type);
    return !!d && Object.values(d.inputs as Record<string, { type: string }>)[0]?.type === 'audio';
  };
  const errors = usePlayer((s) => s.errors);
  return (
    <section className={stacked ? 'rs-pnl__outputs' : 'rs-side__sec rs-side__outputs'}>
      <PanelHeader id="outputs" extra={<span className="rs-side__count rs-num" title="How many Output nodes your project has">{ids.length}</span>} />
      <div className="rs-side__bar">
        <button className="rs-btn rs-side__exportall" onClick={() => void ed.runExport([], ed.exportPrefs(ed.state.activeProject).items)} disabled={enabledCount === 0} title="Export every output that has its box ticked">
          <Icon name="export" size={14} /> Export enabled ({enabledCount})
        </button>
      </div>
      <div className="rs-side__list">
        {ids.length === 0 ? (
          <div className="rs-empty">Add an Output node to export your result.</div>
        ) : (
          ids.map((id) => {
            const n = nodes.find((x) => x.id === id)!;
            const def = io.registry.get(n.type)!;
            const fs = hasFrameParams(def) ? frameSize(project, n) : null;
            const on = n.params.enabled !== false;
            return (
              <Fragment key={id}>
              <div className={`rs-side__outrow${on ? '' : ' is-off'}`}>
                <input type="checkbox" className="rs-side__chk" checked={on} aria-label={`Include ${n.label || def.title} in export`} title="Include in export" onChange={(e) => ed.setParam(id, 'enabled', e.target.checked)} />
              <button
                className={`rs-side__out${sel.includes(id) ? ' is-sel' : ''}`}
                onClick={() => {
                  ed.select([id]);
                  ed.setActiveOutput(id);
                  ed.setViewed(id);
                }}
                title={`${n.label || def.title}${fs ? ` · ${fs.width}×${fs.height}` : ''}: select and view this output`}
              >
                {isAudioOut(id) ? <Icon name="volume" size={14} /> : <span className="rs-side__chip" style={{ background: nodeColor(def) }} />}
                <span className="rs-side__name">{n.label || def.title}</span>
                {active === id && <span className="rs-side__active" title="Active output: previews use its frame">active</span>}
                {errors.has(id) && <Icon name="warn" size={13} />}
                {viewed === id && <Icon name="eye" size={13} />}
              </button>
                {hasKind(def) && <select className="rs-select rs-side__kind" value={String(n.params.kind ?? 'auto')} aria-label="Export type" title={describeOutput(def, n, project)} onChange={(e) => ed.setParam(id, 'kind', e.target.value)}>{kindOptions(def).map((o) => <option key={o.value} value={o.value}>{KIND_SHORT[o.value] ?? o.label}</option>)}</select>}
                <button className="rs-btn rs-btn--ghost rs-side__exp" title="Export just this output (current item)" onClick={() => void ed.runExport([id], 'current')}><Icon name="export" size={14} /></button>
                <button className="rs-btn rs-btn--icon rs-btn--ghost" title="More" aria-label="More export options" onClick={(e) => setMenu({ x: e.clientX, y: e.clientY, id })}><Icon name="menu" size={14} /></button>
              </div>
              {n.type === 'image-out' && readDestinations(n.params).map((d) => (
                <div key={`${id}:${d.id}`} className={`rs-side__outrow rs-side__outrow--dest${d.on ? '' : ' is-off'}`}>
                  <input type="checkbox" className="rs-side__chk" checked={d.on} aria-label={isLiveKind(d.kind) ? `${kindLabel(d.kind)} of ${n.label || def.title}` : `Include ${kindLabel(d.kind)} of ${n.label || def.title} in export`} title={isLiveKind(d.kind) ? 'Switch this plan on or off. Nothing goes out until you start it.' : 'Include in export'} onChange={(e) => ed.setParam(id, 'sendTo', readDestinations(n.params).map((x) => (x.id === d.id ? { ...x, on: e.target.checked } : x)))} />
                  <span className="rs-side__name" title={isLiveKind(d.kind) ? 'Where this output is meant to go (Send to list). Not part of Export.' : 'One more file made from this output (Send to list)'}>Also: {kindLabel(d.kind)}</span>
                </div>
              ))}
              </Fragment>
            );
          })
        )}
      </div>
      {menu && <MenuPopup x={menu.x} y={menu.y} items={[{ label: 'Export this for the whole batch', onClick: () => void ed.runExport([menu.id], 'all') }, { label: 'Export this (current item)', onClick: () => void ed.runExport([menu.id], 'current') }, ...(isAudioOut(menu.id) ? [{ sep: true } as MenuItem, { label: 'Export sound only (WAV)', onClick: () => void ed.runExport([menu.id], 'current', undefined, 'wav') }, { label: 'Export sound only (M4A)', onClick: () => void ed.runExport([menu.id], 'current', undefined, 'm4a') }] : [])]} onClose={() => setMenu(null)} />}
    </section>
  );
}
