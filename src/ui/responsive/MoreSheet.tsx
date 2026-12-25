import { useEffect, useState, type ReactNode } from 'react';
import pkg from '../../../package.json';
import { Icon, type IconName } from '../components/Icon';
import { isDesktop } from '../../io/desktop';
import { reloadInSafeMode } from '../safety';
import { useApp, useEd } from '../store/context';
import type { OpenProject } from '../../io/api';
import { hideSupportLinks } from '../../io/android';
import { DISCORD_URL } from '../../io/update-links';
import { checkNow, openSupportPage } from '../updateNotice';
import { newBlankTab, openFeature } from '../store/features';
import { openHandbook } from '../help/helpStore';
import { showTab } from './shellStore';
import { openLayers } from '../layers-panel/layersStore';
import { pickAndImportFiles } from '../sidebar/pickImport';
import { hasWhatsNew, openWhatsNew, whatsNewLabel } from '../whats-new/open';
import { copyText, perfStore, performanceReport, setPerfPanel } from '../viewer/PerfOverlay';
import { useSelector } from '../store/createStore';
import { pluginHost } from '../../io/plugin-host';
import { usePluginHost } from '../plugins/hooks';
import { pageIcon } from '../plugins/PageHost';
import { IMPORT_EDIT_LIST_LABEL, pickEditList } from '../dialogs/openEditList';

function Row({ icon, label, hint, onClick, href, pressed }: { icon: IconName; label: string; hint?: string; onClick?: () => void; href?: string; pressed?: boolean }) {
  const body = (
    <>
      <Icon name={icon} size={20} />
      <span className="rs-more__lbl">{label}</span>
      {hint && <span className="rs-more__hint">{hint}</span>}
      <Icon name="chevronRight" size={14} />
    </>
  );
  return href ? (
    <a className="rs-more__row" href={href} target="_blank" rel="noopener noreferrer">{body}</a>
  ) : (
    <button className="rs-more__row" onClick={onClick} aria-pressed={pressed}>{body}</button>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rs-more__group">
      <div className="rs-caps rs-more__title">{title}</div>
      <div className="rs-more__rows">{children}</div>
    </section>
  );
}

/**
 * The open projects on a phone: a list with full names (the desktop tab strip squeezed them down to a dot), a close button per row,
 * "Close all" and the closed ones to reopen. Closing never deletes: the project stays saved in this browser / app.
 */
function PhoneProjects() {
  const { ed, io } = useApp();
  const projects = useEd((s) => s.projects);
  const active = useEd((s) => s.activeProject);
  const [closed, setClosed] = useState<OpenProject[]>([]);
  const [showClosed, setShowClosed] = useState(false);
  useEffect(() => {
    let live = true;
    io.projects.listClosed().then((c) => { if (live) setClosed(c); }).catch(() => undefined);
    return () => { live = false; };
  }, [io, projects]);
  const closeAll = async () => {
    const n = projects.length;
    const cur = ed.state.activeProject;
    for (const p of projects) if (p.id !== cur) await ed.closeTab(p.id, true);
    if (cur) await ed.closeTab(cur, true);
    ed.toast(`Closed ${n} ${n === 1 ? 'project' : 'projects'}. They are still saved: find them under Recent.`, 'info');
  };
  return (
    <>
      {projects.map((p) => (
        <div key={p.id} className={`rs-more__proj${p.id === active ? ' is-active' : ''}`}>
          <button className="rs-more__projmain" onClick={() => { if (p.id !== active) void ed.switchTo(p.id); showTab('graph'); }} aria-current={p.id === active ? 'true' : undefined}>
            <span className="rs-more__projdot" aria-hidden="true" />
            <span className="rs-more__lbl">{p.name || 'Untitled'}</span>
            {p.id === active && <span className="rs-more__hint">open now</span>}
          </button>
          <button className="rs-more__projx" aria-label={`Close ${p.name || 'Untitled'}`} onClick={() => void ed.closeTab(p.id)}><Icon name="close" size={16} /></button>
        </div>
      ))}
      <Row icon="close" label="Close all projects" hint="they stay saved" onClick={() => void closeAll()} />
      {closed.length > 0 && <Row icon="restore" label={showClosed ? 'Hide closed projects' : 'Reopen a closed project…'} hint={String(closed.length)} onClick={() => setShowClosed((v) => !v)} />}
      {showClosed && closed.map((c) => (
        <div key={c.id} className="rs-more__proj rs-more__proj--closed">
          <button className="rs-more__projmain" onClick={() => { void ed.reopenProject(c.id); showTab('graph'); }}>
            <span className="rs-more__lbl">{c.name || 'Untitled'}</span>
            <span className="rs-more__hint">reopen</span>
          </button>
        </div>
      ))}
    </>
  );
}

/** The "More" tab: everything the desktop File menu, top bar links and help offer, as a list of thumb-sized rows. */
export function MoreSheet() {
  const app = useApp();
  const { io, ed } = app;
  const [gpu, setGpu] = useState('unknown');
  useEffect(() => {
    const nav = navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ info?: { vendor?: string; architecture?: string; description?: string } } | null> } };
    nav.gpu?.requestAdapter().then((a) => {
      const i = a?.info;
      if (i) setGpu([i.vendor, i.architecture, i.description].filter(Boolean).join(' ') || 'WebGPU (no description)');
    }).catch(() => undefined);
  }, []);
  const bugBody = ['## What happened', '', '', '## Steps', '1. ', '', '## Expected', '', '', '---', `App: RSMPS ${pkg.version}`, `Browser: ${navigator.userAgent}`, `GPU: ${gpu}`].join('\n');
  const bugUrl = `https://github.com/GustafMos/rsmps/issues/new?body=${encodeURIComponent(bugBody)}`;
  const perfOn = useSelector(perfStore, (st) => st.on);
  usePluginHost();
  const pluginPages = pluginHost.pages();
  const mem = io.memory();
  const mb = Math.round((mem.engineCacheBytes + mem.gpuPoolBytes + mem.frameCacheBytes + mem.decodedMediaBytes) / 1048576);

  return (
    <div className="rs-more" data-pane-scroll>
      <Group title="App">
        <Row icon="gear" label="Settings" hint="look, sound, new projects" onClick={() => ed.openDialog('settings')} />
      </Group>
      <Group title="Projects">
        <PhoneProjects />
        <Row icon="plus" label="New project (new tab)" onClick={() => void newBlankTab(ed)} />
        <Row icon="keyboard" label="New game…" onClick={() => openFeature('newgame')} />
        <Row icon="frame" label="New website…" onClick={() => openFeature('newsite')} />
        <Row icon="stack" label="New from template…" onClick={() => openFeature('templates')} />
        <Row icon="image" label="New scan (photos of printed sheets)" onClick={() => void ed.newScanTab()} />
        {isDesktop() && <Row icon="camera" label="Camera & mic for other apps…" hint="Zoom, Discord, OBS" onClick={() => openFeature('vcam')} />}
        <Row icon="open" label="Open file in a new tab…" onClick={() => ed.openFileTab()} />
        <Row icon="plus" label="Import files…" hint="photos, video, sound, 3D" onClick={() => pickAndImportFiles(app)} />
        <Row icon="open" label={IMPORT_EDIT_LIST_LABEL} hint="EDL, XML, OTIO" onClick={() => pickEditList(app)} />
        <Row icon="save" label="Save…" onClick={() => ed.saveFile()} />
        <Row icon="save" label="Save with media…" hint="one file for another computer" onClick={() => void ed.saveWithMedia()} />
      </Group>
      <Group title="Export">
        <Row icon="export" label="Export…" hint="formats and options" onClick={() => ed.openDialog('export')} />
        <Row icon="copy" label="Share this look…" hint="without your media" onClick={() => openFeature('share')} />
      </Group>
      <Group title="Project">
        <Row icon="stack" label="Layers" hint="stack pictures" onClick={() => openLayers(app, null, 'phone')} />
        <Row icon="menu" label="Project settings" onClick={() => { ed.select([]); showTab('inspector'); }} />
        <Row icon="stack" label="Presets…" onClick={() => ed.openDialog('presets')} />
        <Row icon="save" label="Save as preset…" onClick={() => ed.openDialog('savePreset')} />
        <Row icon="open" label="Backups…" onClick={() => ed.openDialog('backups')} />
        <Row icon="file" label="Print blank sheets…" onClick={() => ed.openDialog('blankSheets')} />
      </Group>
      <Group title="Tools">
        <Row icon="palette" label="Palette Studio…" onClick={() => { ed.studioTarget = null; ed.openDialog('palette'); }} />
        <Row icon="puzzle" label="Plugins…" onClick={() => ed.openDialog('plugins')} />
      </Group>
      {pluginPages.length > 0 && (
        <Group title="Pages">
          {pluginPages.map((p) => <Row key={p.id} icon={pageIcon(p.icon)} label={p.title} hint={pluginHost.info(p.packId)?.name} onClick={() => pluginHost.openPage(p.id)} />)}
        </Group>
      )}
      <Group title="Help">
        {hasWhatsNew() && <Row icon="check" label={whatsNewLabel()} hint="try each new thing, send what you found" onClick={() => void openWhatsNew(app).then(() => showTab('graph'))} />}
        <Row icon="help" label="Node handbook" hint="what every node does" onClick={openHandbook} />
        <Row icon="help" label="Keyboard shortcuts" hint="for a connected keyboard" onClick={() => ed.openDialog('shortcuts')} />
        <Row icon="keyboard" label="Customize shortcuts…" onClick={() => ed.openDialog('keymap')} />
        <Row icon="help" label="About RSMPS…" onClick={() => ed.openDialog('about')} />
        <Row icon="bug" label="Report a bug" href={bugUrl} />
        <Row icon="plug" label="Join the Discord" hint="help shape RSMPS" href={DISCORD_URL} />
        {!hideSupportLinks() && <Row icon="coffee" label="Support" href="https://ko-fi.com/ripscorpy" />}
        {isDesktop() && <Row icon="check" label="Check for updates…" onClick={() => void checkNow(ed)} />}
        {isDesktop() && !hideSupportLinks() && <Row icon="coffee" label="Support RSMPS…" hint="one-time or monthly" onClick={() => openSupportPage()} />}
      </Group>
      <Group title="Performance">
        <Row
          icon="check"
          label="Performance readout"
          hint={perfOn ? 'On' : 'Off'}
          pressed={perfOn}
          onClick={() => {
            setPerfPanel(io, !perfOn);
            if (!perfOn) ed.toast('Performance readout is on. Open the Viewer, press play, and the numbers appear over the picture.', 'ok');
          }}
        />
        {perfOn && (
          <Row
            icon="copy"
            label="Copy performance report"
            hint="after playing your clip"
            onClick={() => {
              const snap = io.player.perfSnapshot();
              if (!snap) return;
              void copyText(performanceReport(app, snap)).then((ok) =>
                ed.toast(ok ? 'The performance report was copied. Paste it into a message.' : 'Your browser did not allow copying. Open the Viewer and use the Copy performance report button there.', ok ? 'ok' : 'error'),
              );
            }}
          />
        )}
      </Group>
      <Group title="Safety">
        <Row icon="warn" label="Reload in safe mode (rendering paused)" onClick={() => reloadInSafeMode(app)} />
        <Row
          icon="copy"
          label="Copy graph for bug report"
          onClick={() =>
            navigator.clipboard.writeText(JSON.stringify(ed.state.graph, null, 1)).then(
              () => ed.toast('Graph copied. Paste it into the bug report yourself if you are happy to share it.', 'ok'),
              () => ed.toast('Clipboard is not available here.', 'error'),
            )
          }
        />
      </Group>
      <p className="rs-more__foot rs-num">RSMPS {pkg.version} · memory in use {mb} MB (this tab only)</p>
    </div>
  );
}
