import { bugReportUrl } from '../lib/bugReport';
import { PanelsMenu, panelMenuItems } from '../panels/PanelsMenu';
import { usePanelActions } from '../panels/usePanelActions';
import { usePanels } from '../store/panels';
import { useViewportClass } from '../responsive/viewport';
import { pickAndImportFiles } from '../sidebar/pickImport';
import { BETA } from '../aboutCopy';
import { Icon } from '../components/Icon';
import { MenuButton, type MenuItem } from '../components/Menu';
import { pluginHost } from '../../io/plugin-host';
import { usePluginHost } from '../plugins/hooks';
import { useEffect, useState } from 'react';
import pkg from '../../../package.json';
import { exportCount } from '../../engine/graph';
import { resolveActiveOutput } from '../store/editor';
import { useApp, useEd } from '../store/context';
import { usePanelToggles } from '../responsive/TabletDrawer';
import { reloadInSafeMode } from '../safety';
import { isDesktop } from '../../io/desktop';
import { hideSupportLinks } from '../../io/android';
import { DISCORD_URL } from '../../io/update-links';
import { checkNow, openSupportPage } from '../updateNotice';
import { addCurrent } from '../store/queue';
import { newBlankTab, openFeature } from '../store/features';
import { openHandbook } from '../help/helpStore';
import { hasWhatsNew, openWhatsNew, whatsNewLabel } from '../whats-new/open';
import { OlderChip } from '../upgrade/UpgradeDialog';
import { withDesktopItems } from './desktopMenu';
import { useSystemMenu } from './useSystemMenu';
import { useWallpaper } from './useWallpaper';
import { openSettings } from '../settings/SettingsDialog';
import './topbar.css';
import '../scan/scan.css';
import { IMPORT_EDIT_LIST_LABEL, pickEditList } from '../dialogs/openEditList';

export function TopBar() {
  const app = useApp();
  const { io, ed } = app;
  // a scan tab has no graph name of its own: the bar shows the tab's name (read-only; rename the tab itself) instead of the graph's "Untitled"
  const name = useEd((s) => (s.mode === 'scan' ? (s.projects.find((p) => p.id === s.activeProject)?.name ?? 'Scan') : s.graph.name));
  const isScan = useEd((s) => s.mode === 'scan');
  const canUndo = useEd((s) => s.canUndo);
  const canRedo = useEd((s) => s.canRedo);
  const mode = useEd((s) => s.mode);
  const enabledCount = useEd((s) => exportCount(s.graph, io.registry));
  // an Output node is selected: the Floating cards look lights Export up then (classic ignores the attribute)
  const outSelected = useEd((s) => s.selection.some((id) => io.registry.get(s.graph.nodes.find((n) => n.id === id)?.type ?? '')?.category === 'output'));
  const { mediaOpen, inspectorOpen: rightOpen, toggleMedia, toggleInspector, openInspector } = usePanelToggles(); // desktop: fold the media rail / hide the inspector; tablet: open the drawers

  // Non-personal technical context only: no project name, file names or graph contents.
  const [gpu, setGpu] = useState('unknown');
  useEffect(() => {
    const nav = navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ info?: { vendor?: string; architecture?: string; description?: string } } | null> } };
    nav.gpu
      ?.requestAdapter()
      .then((a) => {
        const i = a?.info;
        if (i) setGpu([i.vendor, i.architecture, i.description].filter(Boolean).join(' ') || 'WebGPU (no description)');
      })
      .catch(() => undefined);
  }, []);
  const bugUrl = bugReportUrl(gpu);

  const open = () => ed.openFileTab();
  const cls = useViewportClass();
  const panels = usePanels((s) => s.panels);
  const viewerPopped = usePanels((s) => s.viewerPopped);
  const panelAct = usePanelActions();
  const panelItems = panelMenuItems(panels, panelAct, viewerPopped);
  const save = () => ed.saveFile();
  const mem = io.memory();
  const mb = Math.round((mem.engineCacheBytes + mem.gpuPoolBytes + mem.frameCacheBytes + mem.decodedMediaBytes) / 1048576);

  usePluginHost();
  const wallpaper = useWallpaper();
  const pluginPages = pluginHost.pages(); // full-screen pages installed plugin packs add
  const fileItems: MenuItem[] = [
    { label: 'New project (new tab)', onClick: () => void newBlankTab(ed), shortcut: 'Ctrl+Alt+T' },
    { label: 'New game…', onClick: () => openFeature('newgame') },
    { label: 'New website…', onClick: () => openFeature('newsite') },
    { label: 'New scan (photos of printed sheets)', onClick: () => void ed.newScanTab() },
    { label: 'Print blank sheets…', onClick: () => ed.openDialog('blankSheets') },
    { label: 'New from template…', onClick: () => openFeature('templates') },
    { label: 'Open file in a new tab…', onClick: open, shortcut: 'Ctrl+O' },
    { label: 'Import files…', onClick: () => pickAndImportFiles(app), shortcut: 'Ctrl+I' },
    { label: IMPORT_EDIT_LIST_LABEL, onClick: () => pickEditList(app) },
    { label: 'Save…', onClick: save, shortcut: 'Ctrl+S' },
    { label: 'Save with media…', onClick: () => void ed.saveWithMedia() },
    { sep: true },
    { label: 'Presets…', onClick: () => ed.openDialog('presets') },
    { label: 'Save as preset…', onClick: () => ed.openDialog('savePreset') },
    { label: 'Share this look…', onClick: () => openFeature('share') },
    { label: 'Render queue…', onClick: () => openFeature('queue') },
    ...(wallpaper?.available ? [{ label: 'Set as wallpaper', onClick: () => void ed.setAsWallpaper() }, ...(wallpaper.running ? [{ label: 'Stop wallpaper', onClick: () => void ed.stopLiveWallpaper() }] : [])] : []),
    { label: 'Stop-motion capture…', onClick: () => openFeature('stopmotion') },
    { sep: true },
    { label: 'Project settings', onClick: () => { ed.select([]); openInspector(); } },
    { label: 'Backups…', onClick: () => ed.openDialog('backups') },
    { label: 'Settings…', icon: 'gear', onClick: () => ed.openDialog('settings'), shortcut: 'Ctrl+,' },
    { label: 'Reload in safe mode (rendering paused)', onClick: () => reloadInSafeMode(app) },
    { label: 'Palette Studio…', onClick: () => { ed.studioTarget = null; ed.openDialog('palette'); } },
    { label: 'Plugins…', onClick: () => ed.openDialog('plugins') },
    ...(pluginPages.length ? [{ label: 'Pages', icon: 'stack' as const, items: pluginPages.map((p) => ({ label: p.title, onClick: () => pluginHost.openPage(p.id) })) }] : []),
    { sep: true },
    {
      label: 'Copy graph for bug report',
      onClick: () =>
        navigator.clipboard.writeText(JSON.stringify(ed.state.graph, null, 1)).then(
          () => ed.toast('Graph copied. Paste it into the bug report yourself if you are happy to share it.', 'ok'),
          () => ed.toast('Clipboard is not available here.', 'error'),
        ),
    },
    { label: `Memory in use: ${mb} MB (this tab only)`, disabled: true, systemMenu: false },
    ...(cls === 'desktop' ? [{ label: 'Panels', icon: 'panels' as const, items: panelItems }] : []),
    { label: 'Help', icon: 'help', items: [...(hasWhatsNew() ? [{ label: whatsNewLabel(), onClick: () => void openWhatsNew(app) }] : []), { label: 'Node handbook', onClick: openHandbook }, { label: 'Keyboard shortcuts', onClick: () => ed.openDialog('shortcuts'), shortcut: '?' }] },
    { label: 'Customize shortcuts…', onClick: () => ed.openDialog('keymap') },
    { label: 'About RSMPS…', onClick: () => ed.openDialog('about') },
    { label: 'Report a bug…', onClick: () => window.open(bugUrl, '_blank', 'noopener') }, // also in the menu: the top bar hides its link buttons on narrow windows
    { label: 'Join the Discord…', onClick: () => window.open(DISCORD_URL, '_blank', 'noopener') },
    ...(hideSupportLinks() ? [] : [{ label: 'Support (Ko-fi)…', onClick: () => window.open('https://ko-fi.com/ripscorpy', '_blank', 'noopener') }]),
    ...(isDesktop()
      ? [
          { label: 'Check for updates…', onClick: () => void checkNow(ed) },
          ...(hideSupportLinks() ? [] : [{ label: 'Support RSMPS…', onClick: () => openSupportPage() }]),
        ]
      : []),
  ];

  const hasSel = useEd((s) => s.selection.length > 0);
  const editItems: MenuItem[] = [
    { label: 'Undo', icon: 'undo', onClick: () => ed.undo(), shortcut: 'Ctrl+Z', disabled: !canUndo },
    { label: 'Redo', icon: 'redo', onClick: () => ed.redo(), shortcut: 'Ctrl+Y', disabled: !canRedo },
    { sep: true },
    { label: 'Cut', onClick: () => ed.cut(), disabled: !hasSel },
    { label: 'Copy', icon: 'copy', onClick: () => ed.copy(), shortcut: 'Ctrl+C', disabled: !hasSel },
    { label: 'Paste', onClick: () => ed.paste(), shortcut: 'Ctrl+V', disabled: !ed.hasClipboard() },
    { label: 'Duplicate', icon: 'copy', onClick: () => ed.duplicate(), shortcut: 'Ctrl+D', disabled: !hasSel },
    { label: 'Delete', icon: 'trash', onClick: () => ed.deleteSelection(), shortcut: 'Del', disabled: !hasSel },
    { sep: true },
    { label: 'Select all', icon: 'selectAll', onClick: () => ed.selectAll(), shortcut: 'Ctrl+A' },
    { sep: true },
    { label: 'Tidy up', icon: 'layout', onClick: () => ed.autoLayout(true), shortcut: 'L' },
  ];

  // the packaged app adds what the system menu bar had (Windows and Linux hide it; macOS mirrors these menus into it)
  const menus = withDesktopItems(fileItems, cls === 'desktop' ? panelItems : [], { openPhoneLink: () => openSettings(ed, 'phone') });
  const viewItems = menus.view;
  const systemMenu = useSystemMenu([
    { label: 'File', items: menus.file },
    { label: 'Edit', items: editItems },
    { label: 'View', items: viewItems },
  ]);

  return (
    <header className="rs-top">
      <div className="rs-top__brand">
        <img src={`${import.meta.env.BASE_URL}ripscorpy-mark.png`} alt="" width={32} height={32} />
        <span className="rs-top__word">RSMPS</span>
        <button className="rs-top__beta" onClick={() => ed.openDialog('about')} title={`${BETA.short} ${BETA.ask} Click for details.`}>{BETA.badge}</button>
      </div>
      {!systemMenu && (
        <>
          <MenuButton items={menus.file} className="rs-btn rs-btn--ghost">File <Icon name="chevronDown" size={12} /></MenuButton>
          <MenuButton items={editItems} className="rs-btn rs-btn--ghost">Edit <Icon name="chevronDown" size={12} /></MenuButton>
          {viewItems.length > 0 && <MenuButton items={viewItems} className="rs-btn rs-btn--ghost">View <Icon name="chevronDown" size={12} /></MenuButton>}
          <div className="rs-top__sep" />
        </>
      )}
      <button className="rs-btn rs-btn--icon rs-btn--ghost" disabled={!canUndo} onClick={() => ed.undo()} title="Undo (Ctrl+Z)" aria-label="Undo"><Icon name="undo" /></button>
      <button className="rs-btn rs-btn--icon rs-btn--ghost" disabled={!canRedo} onClick={() => ed.redo()} title="Redo (Ctrl+Y)" aria-label="Redo"><Icon name="redo" /></button>
      <div className="rs-top__sep" />
      <input
        className="rs-top__name"
        value={name}
        spellCheck={false}
        aria-label="Project name"
        title={isScan ? 'Scan tab name: double-click the tab to rename it' : 'Project name'}
        readOnly={isScan}
        placeholder="Untitled"
        onChange={(e) => ed.setName(e.target.value)}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }}
      />
      <OlderChip />
      <div className="rs-top__spacer" />
      <button className={`rs-btn rs-btn--icon rs-btn--ghost${mediaOpen ? ' is-on' : ''}`} onClick={toggleMedia} title="Show or hide your media: the clips, pictures and sounds in this project" aria-label="Show or hide media"><Icon name="folder" /></button>
      <button className={`rs-btn rs-btn--icon rs-btn--ghost${rightOpen ? ' is-on' : ''}`} onClick={toggleInspector} title="Show or hide the settings of the selected node (Inspector)" aria-label="Show or hide node settings"><Icon name="menu" /></button>
      <PanelsMenu />
      <div className="rs-top__sep" />
      <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={open} title="Open a project file in a new tab (Ctrl+O)" aria-label="Open a project file"><Icon name="open" /></button>
      <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={save} title="Save this project to a file (Ctrl+S)" aria-label="Save project"><Icon name="save" /></button>
      <div className="rs-top__sep" />
      <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => { ed.studioTarget = null; ed.openDialog('palette'); }} title="Palette Studio: make colour palettes from harmonies or a picture" aria-label="Palette Studio"><Icon name="palette" /></button>
      <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => ed.openDialog('plugins')} title="Plugins: add extra nodes and tools" aria-label="Plugins"><Icon name="puzzle" /></button>
      <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => ed.openDialog('settings')} title="App settings (Ctrl+,)" aria-label="App settings"><Icon name="gear" /></button>
      <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => ed.openDialog('shortcuts')} title="Help: keyboard shortcuts (?)" aria-label="Help and keyboard shortcuts"><Icon name="help" /></button>
      <div className="rs-top__sep" />
      {!hideSupportLinks() && <a className="rs-btn rs-top__link rs-top__support" href="https://ko-fi.com/ripscorpy" target="_blank" rel="noopener noreferrer" title="Buy me a coffee: it feeds two cats" aria-label="Support"><Icon name="coffee" /><span className="rs-top__label">Support</span></a>}
      <a className="rs-btn rs-top__link rs-top__bug" href={bugUrl} target="_blank" rel="noopener noreferrer" title="Report a bug on GitHub (only app version, browser and GPU are pre-filled)" aria-label="Report a bug"><Icon name="bug" /><span className="rs-top__label">Report a bug</span></a>
      <div className="rs-top__sep" />
      <div className="rs-top__split" data-out={outSelected ? 'sel' : undefined}>
        <button className="rs-btn rs-btn--primary" onClick={() => void ed.runExport([], ed.exportPrefs(ed.state.activeProject).items)} disabled={enabledCount === 0} title="Export the outputs that are ticked (Outputs panel)"><Icon name="export" /> Export ({enabledCount})</button>
        <MenuButton className="rs-btn rs-btn--primary rs-top__caret" title="More export options" items={[
          { label: 'Export enabled outputs', onClick: () => void ed.runExport([], ed.exportPrefs(ed.state.activeProject).items) },
          { label: 'Export active output only', onClick: () => { const id = resolveActiveOutput(ed.state, io.registry); if (id) void ed.runExport([id], 'current'); else ed.toast('There is no output node.', 'error'); } },
          { sep: true },
          { head: 'Export active output as' },
          { label: 'Video', onClick: () => ed.exportAs('video') },
          { label: 'Still image', onClick: () => ed.exportAs('image') },
          { label: 'Image sequence', onClick: () => ed.exportAs('sequence') },
          { label: 'Sprite sheet', onClick: () => ed.exportAs('spritesheet') },
          { sep: true },
          { label: 'Export…', onClick: () => ed.openDialog('export'), shortcut: 'Ctrl+E' },
          { sep: true },
          { label: 'Add to render queue', onClick: () => { if (addCurrent(app)) { ed.toast('Added to the render queue.', 'ok'); openFeature('queue'); } } },
          { label: 'Render queue…', onClick: () => openFeature('queue') },
        ]}><Icon name="chevronDown" size={12} /></MenuButton>
      </div>
    </header>
  );
}
