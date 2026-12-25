import { useEffect, useRef, useState } from 'react';
import type { OpenProject } from '../../io/api';
import { Icon } from '../components/Icon';
import { MenuButton, MenuPopup, type MenuItem } from '../components/Menu';
import { useApp, useEd } from '../store/context';
import { openPresetInNewTab, usePresetList } from '../components/PresetRow';
import { newBlankTab, openFeature } from '../store/features';
import { useViewport } from '../responsive/viewport';
import './tabs.css';

function ago(t: number): string {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
}

/** One tab per open project. Only the active project is in memory; background tabs are just this metadata. */
export function ProjectTabs() {
  const app = useApp();
  const { ed, io } = app;
  const presets = usePresetList().filter((p) => p.builtin);
  const projects = useEd((s) => s.projects);
  const active = useEd((s) => s.activeProject);
  const phone = useViewport().cls === 'phone'; // the phone's name field is in its top bar, which shows the prompt (PhoneShell)
  const namePrompt = useEd((s) => (phone ? null : s.namePrompt));
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string; closed: OpenProject[] } | null>(null);
  const [tip, setTip] = useState<{ p: OpenProject; x: number } | null>(null);
  const dragId = useRef<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);

  // the preview never outlives the pointer: it goes with a window blur, a key press or the strip changing (tabs closed, added or reordered)
  useEffect(() => {
    const off = () => setTip(null);
    window.addEventListener('blur', off);
    window.addEventListener('keydown', off, true);
    return () => { window.removeEventListener('blur', off); window.removeEventListener('keydown', off, true); };
  }, []);
  useEffect(() => setTip(null), [projects.length, active]);

  useEffect(() => {
    // keep the active tab visible
    strip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active, projects.length]);

  const openMenu = async (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    const closed = await io.projects.listClosed().catch(() => []);
    setMenu({ x: e.clientX, y: e.clientY, id, closed });
  };

  const items = (m: NonNullable<typeof menu>): MenuItem[] => [
    { label: 'Rename', onClick: () => setRenaming(m.id) },
    { label: 'Duplicate', onClick: () => void ed.duplicateTab(m.id) },
    { label: 'Close', onClick: () => void ed.closeTab(m.id), shortcut: m.id === active ? 'Ctrl+Alt+W' : undefined },
    {
      label: 'Close others',
      disabled: projects.length < 2,
      onClick: async () => {
        for (const p of projects) if (p.id !== m.id) await ed.closeTab(p.id);
        if (m.id !== ed.state.activeProject) await ed.switchTo(m.id);
      },
    },
    { sep: true },
    { head: 'Reopen closed project' },
    ...(m.closed.length ? m.closed.map((c) => ({ label: `${c.name} · ${ago(c.updatedAt)}`, onClick: () => void ed.reopenProject(c.id) })) : [{ label: 'No recently closed projects', disabled: true }]),
  ];

  return (
    <div className="rs-tabs" role="tablist" aria-label="Open projects" ref={strip} onPointerLeave={() => setTip(null)} onScroll={() => setTip(null)}>
      {projects.map((p) => (
        <div
          key={p.id}
          role="tab"
          aria-selected={p.id === active}
          tabIndex={0}
          className={`rs-tab${p.id === active ? ' is-active' : ''}${namePrompt === p.id ? ' is-naming' : ''}`}
          draggable={renaming !== p.id && namePrompt !== p.id}
          onDragStart={() => { dragId.current = p.id; setTip(null); }}
          onDragEnd={() => { dragId.current = null; setTip(null); }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => {
            const from = dragId.current;
            dragId.current = null;
            if (!from || from === p.id) return;
            const ids = projects.map((x) => x.id).filter((i) => i !== from);
            ids.splice(ids.indexOf(p.id) + (projects.findIndex((x) => x.id === from) < projects.findIndex((x) => x.id === p.id) ? 1 : 0), 0, from);
            void ed.reorderTabs(ids);
          }}
          onClick={() => { setTip(null); void ed.switchTo(p.id); }}
          onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); void ed.closeTab(p.id); } }}
          onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }}
          onDoubleClick={() => setRenaming(p.id)}
          onContextMenu={(e) => void openMenu(e, p.id)}
          onKeyDown={(e) => { if (e.key === 'Enter') void ed.switchTo(p.id); }}
          onPointerEnter={(e) => { if (e.pointerType === 'mouse') setTip({ p, x: e.currentTarget.getBoundingClientRect().left }); }}
          onPointerLeave={() => setTip(null)}
          onPointerCancel={() => setTip(null)}
        >
          {(p as { kind?: string }).kind === 'game' && <span className="rs-tab__kind rs-tab__kind--game" title="Game"><Icon name="keyboard" size={12} /></span>}
          {(p as { kind?: string }).kind === 'scan' && <span className="rs-tab__kind" title="Scan"><Icon name="image" size={12} /></span>}
          {p.dirty && <span className="rs-tab__dot" title="Edited since the last file save" />}
          {renaming === p.id || namePrompt === p.id ? (
            <input
              className="rs-tab__rename"
              autoFocus
              defaultValue={namePrompt === p.id ? '' : p.name}
              placeholder={namePrompt === p.id ? 'Name it (Enter to skip)' : undefined}
              onClick={(e) => e.stopPropagation()}
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') { setRenaming(null); ed.dismissNamePrompt(); }
              }}
              onBlur={(e) => {
                const v = e.currentTarget.value.trim();
                setRenaming(null);
                if (namePrompt === p.id && (!v || v === p.name)) ed.dismissNamePrompt(); // skipped: keep the default name
                else void ed.renameTab(p.id, e.currentTarget.value);
              }}
            />
          ) : (
            <span className="rs-tab__name">{p.name || 'Untitled'}</span>
          )}
          <button className="rs-tab__x" aria-label={`Close ${p.name}`} title="Close (middle-click)" onClick={(e) => { e.stopPropagation(); void ed.closeTab(p.id); }}>
            <Icon name="close" size={12} />
          </button>
        </div>
      ))}
      <button className="rs-btn rs-btn--icon rs-btn--ghost rs-tabs__new" onClick={() => void newBlankTab(ed)} title="New project in a new tab (Ctrl+Alt+T)" aria-label="New tab">
        <Icon name="plus" />
      </button>
      <MenuButton className="rs-btn rs-btn--icon rs-btn--ghost rs-tabs__new" title="New project, game, website or scan" items={[{ label: 'New project', onClick: () => void newBlankTab(ed), shortcut: 'Ctrl+Alt+T' }, { label: 'New game…', onClick: () => openFeature('newgame') }, { label: 'New website…', onClick: () => openFeature('newsite') }, { label: 'New scan', onClick: () => void ed.newScanTab() }, { label: 'New from template…', onClick: () => openFeature('templates') }, ...(presets.length ? [{ sep: true } as MenuItem, { head: 'Start from a preset' } as MenuItem, ...presets.slice(0, 5).map((p) => ({ label: p.name, onClick: () => void openPresetInNewTab(app, p.id, p.name) })), { label: 'More presets…', onClick: () => ed.openDialog('presets') }] : [])]}><Icon name="chevronDown" size={12} /></MenuButton>
      <span className="rs-tabs__mem" title="Only the active tab is loaded. Background tabs keep just their name and a thumbnail; undo history is cleared when you switch tabs.">
        1 live
      </span>
      {tip && renaming !== tip.p.id && namePrompt !== tip.p.id && (
        <div className="rs-tab__tip" style={{ left: Math.max(4, tip.x) }}>
          {tip.p.thumbnail ? <img src={tip.p.thumbnail} alt="" /> : <div className="rs-tab__nothumb">No preview yet</div>}
          <strong>{tip.p.name}</strong>
          <span>Edited {ago(tip.p.updatedAt)}</span>
        </div>
      )}
      {menu && <MenuPopup x={menu.x} y={menu.y} items={items(menu)} onClose={() => setMenu(null)} />}
    </div>
  );
}
