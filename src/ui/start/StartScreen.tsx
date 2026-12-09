import { BETA } from '../aboutCopy';
import { bugReportUrl } from '../lib/bugReport';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { OpenProject } from '../../io/api';
import type { GraphDoc } from '../../engine/types';
import { NEEDS_TEXT, availableTemplates, emptyGameGraph, starterGameGraph, isBlankGraph, templateGraph, templateGroups, type Template } from '../../io/templates';
import { Icon } from '../components/Icon';
import { Dialog } from '../dialogs/Dialog';
import { useSelector } from '../store/createStore';
import { useApp, useEd } from '../store/context';
import { dismissStart, featureStore, openFeature } from '../store/features';
import { importSharedFile } from '../share/ShareDialogs';
import { safetyStore } from '../safety';
import type { IconName } from '../components/Icon';
import { templateThumb } from './thumbs';
import { showTab } from '../responsive/shellStore';
import { DISCORD_URL } from '../../io/update-links';
import scanExample1 from '../../../docs/screenshots/scan-example-1.webp';
import scanExample2 from '../../../docs/screenshots/scan-example-2.webp';
import { APP_VERSION, hasWhatsNew, isBetaBuild, openWhatsNew, whatsNewLabel, whatsNewSummary } from '../whats-new/open';
import '../whats-new/whatsnew.css';
import './start.css';

const PREF_KEY = 'rsmps.ui.startScreen';
const readPref = (): boolean => {
  try {
    return localStorage.getItem(PREF_KEY) !== 'off';
  } catch {
    return true;
  }
};
/** The same choice for the Settings page: whether the start screen shows while a project is blank. Read when the start screen is next shown. */
export const readStartScreenPref = readPref;
export function saveStartScreenPref(on: boolean): void {
  try {
    if (on) localStorage.removeItem(PREF_KEY);
    else localStorage.setItem(PREF_KEY, 'off');
  } catch {
    /* lasts for this session */
  }
}

/** Open a template in a new tab; a project that is still blank is closed afterwards so a fresh start does not leave an empty tab behind. */
export async function openTemplate(app: ReturnType<typeof useApp>, t: Template): Promise<void> {
  const { ed, io } = app;
  const before = ed.state.activeProject;
  const blank = !!before && isBlankGraph(ed.state.graph, io.registry);
  await ed.newProjectTab(templateGraph(t), t.kind === 'game' ? 'game' : 'graph');
  if (blank && before && ed.state.activeProject !== before) await ed.closeTab(before).catch(() => undefined);
}

/** Start with nothing but an Output node: the project keeps its settings (size, frame rate, length), every other node goes. */
export async function startBare(app: ReturnType<typeof useApp>): Promise<void> {
  const { ed, io } = app;
  const g = ed.state.graph;
  const before = ed.state.activeProject;
  const blank = !!before && isBlankGraph(g, io.registry);
  dismissStart(); // the new project is blank too: without this the start screen would cover it again at once
  await ed.newProjectTab({ schema: 'rsmps/graph', version: 2, name: 'Untitled', project: { ...g.project }, nodes: [{ id: 'out', type: 'image-out', x: 0, y: 0, params: {} }], edges: [] });
  if (blank && before && ed.state.activeProject !== before) await ed.closeTab(before).catch(() => undefined);
}

/** The icon a template's group shows on its tile while there is no picture (yet). */
const GROUP_ICON: Record<string, IconName> = { Film: 'video', 'Pixel art': 'grid', 'Video art': 'video', '3D': 'cube', 'Paper & scan': 'image', 'Audio-reactive': 'audio', Color: 'palette', Captions: 'file', Games: 'keyboard' };

function Tile({ t, onOpen }: { t: Template; onOpen: () => void }) {
  const app = useApp();
  const noRender = useSelector(safetyStore, (s) => s.paused);
  // undefined: the picture is on its way; null: there is none (needs media, safe mode, could not render)
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (noRender) {
      setSrc((p) => p ?? null); // safe mode: nothing renders, so no thumbnail is asked for
      return;
    }
    let live = true;
    const id = setTimeout(() => void templateThumb(app, t).then((u) => live && setSrc(u)), 400);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [app, t, noRender]);
  const state = src ? 'ready' : src === undefined && !t.needs ? 'wait' : 'none';
  return (
    <button className="rs-tile" onClick={onOpen} title={t.description}>
      <div className={`rs-tile__img is-${state}`}>{src ? <img src={src} alt="" /> : <Icon name={GROUP_ICON[t.group] ?? 'image'} size={28} />}</div>
      <div className="rs-tile__title">{t.title}</div>
      <div className="rs-tile__desc">{t.description}</div>
      {t.needs && <div className="rs-tile__needs">{NEEDS_TEXT[t.needs]}</div>}
    </button>
  );
}

/** The "Test this beta" / "What's new in 0.8" tile at the top of the templates: the project where every new thing sits in a frame, ready to try. */
function WhatsNewDrawer({ onPicked }: { onPicked?: () => void }) {
  const app = useApp();
  if (!hasWhatsNew()) return null;
  const { total, tried } = whatsNewSummary();
  const beta = isBetaBuild();
  return (
    <section className="rs-start__group" aria-label={whatsNewLabel()}>
      <h3 className="rs-caps">{whatsNewLabel()}</h3>
      <button className="rs-whatsnew" data-version={APP_VERSION} onClick={() => { onPicked?.(); void openWhatsNew(app); }}>
        <Icon name="check" size={28} />
        <span className="rs-whatsnew__text">
          <span className="rs-whatsnew__title">{beta ? 'Try what is new in this beta' : 'See what is new'}</span>
          <span className="rs-whatsnew__desc">
            {beta ? `${total} things new in this beta, each ready to try. Mark what works and send it in one tap.` : `Everything new in ${whatsNewLabel().replace("What's new in ", '')}, each ready to try.`}
          </span>
        </span>
        <span className="rs-whatsnew__count">{tried > 0 ? `${tried} of ${total} tried` : `${total} to try`}</span>
      </button>
    </section>
  );
}

/** Template tiles by group, with the two example scans in "Paper & scan". */
export function TemplateGallery({ onPicked }: { onPicked?: () => void }) {
  const app = useApp();
  const { ed, io } = app;
  const groups = templateGroups(availableTemplates(io.registry));
  return (
    <>
      <WhatsNewDrawer onPicked={onPicked} />
      {groups.map(({ group, items }) => (
        <section className="rs-start__group" key={group}>
          <h3 className="rs-caps">{group}</h3>
          <div className="rs-start__grid">
            {items.map((t) => (
              <Tile key={t.id} t={t} onOpen={() => { onPicked?.(); void openTemplate(app, t); }} />
            ))}
            {group === 'Paper & scan' &&
              [scanExample1, scanExample2].map((src, i) => (
                <button key={src} className="rs-tile" onClick={() => { onPicked?.(); void ed.newScanTab(); }} title="Example of an animation drawn on paper, photographed and scanned back. Click to start your own scan.">
                  <div className="rs-tile__img"><img src={src} alt={`Example scan animation ${i + 1}`} /></div>
                  <div className="rs-tile__title">Example scan {i + 1}</div>
                  <div className="rs-tile__desc">Drawn on printed sheets and photographed. Click to start your own.</div>
                </button>
              ))}
          </div>
        </section>
      ))}
    </>
  );
}

function Recent() {
  const { ed, io } = useApp();
  const active = useEd((s) => s.activeProject);
  const [list, setList] = useState<{ p: OpenProject; closed: boolean }[]>([]);
  useEffect(() => {
    let live = true;
    void (async () => {
      const open = (await io.projects.listOpen().catch(() => [])).filter((p) => p.id !== active).map((p) => ({ p, closed: false }));
      const closed = (await io.projects.listClosed().catch(() => [])).map((p) => ({ p, closed: true }));
      if (live) setList([...open, ...closed].sort((a, b) => b.p.updatedAt - a.p.updatedAt).slice(0, 6));
    })();
    return () => {
      live = false;
    };
  }, [io, active]);
  if (!list.length) return null;
  return (
    <section className="rs-start__group">
      <h3 className="rs-caps">Recent projects</h3>
      <div className="rs-start__recent">
        {list.map(({ p, closed }) => (
          <button key={p.id} className="rs-btn" onClick={() => void (closed ? ed.reopenProject(p.id) : ed.switchTo(p.id))}>
            {p.name || 'Untitled'}
          </button>
        ))}
      </div>
    </section>
  );
}

function Actions() {
  const app = useApp();
  const { ed } = app;
  return (
    <div className="rs-start__actions">
      <button className="rs-btn rs-btn--primary" onClick={() => void ed.openFileTab()}><Icon name="open" /> Open file…</button>
      <button className="rs-btn" onClick={() => openFeature('newgame')}><Icon name="keyboard" /> New game</button>
      <button className="rs-btn" onClick={() => void ed.newScanTab()}><Icon name="image" /> New scan</button>
      <button className="rs-btn" onClick={() => ed.openDialog('blankSheets')}><Icon name="file" /> Print blank sheets</button>
      <button className="rs-btn" onClick={() => void importSharedFile(app)}><Icon name="copy" /> Open a shared look…</button>
    </div>
  );
}

/** New game: what to start from. Nothing is created until a card is picked. */
export function NewGameDialog() {
  const app = useApp();
  const close = () => openFeature(null);
  const games = availableTemplates(app.io.registry).filter((t) => t.kind === 'game');
  const start = (graph: GraphDoc) => {
    close();
    void app.ed.newProjectTab(graph, 'game').then(() => showTab('view'));
  };
  const cards: { key: string; title: string; desc: string; make: () => GraphDoc }[] = [
    { key: 'empty', title: 'Empty game', desc: 'Start from nothing. A controller and a short hint on screen; you add the rest.', make: () => emptyGameGraph() },
    { key: 'car', title: 'Simple car', desc: 'A pink car you drive on an oval road. Collect gems and race 3 laps.', make: () => starterGameGraph() },
    ...games.map((t) => ({ key: t.id, title: t.title, desc: t.description, make: () => templateGraph(t) })),
  ];
  return (
    <Dialog title="Start a new game" onClose={close} width={620} footer={<button className="rs-btn" onClick={close}>Cancel</button>}>
      <div className="rs-newgame">
        {cards.map((c) => (
          <button key={c.key} className="rs-newgame__card" onClick={() => start(c.make())}>
            <Icon name="keyboard" size={24} />
            <span className="rs-newgame__title">{c.title}</span>
            <span className="rs-newgame__desc">{c.desc}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

/** File > New from template…: the same gallery in a dialog. */
export function TemplatesDialog() {
  const close = () => openFeature(null);
  return (
    <Dialog title="New from template" onClose={close} width={760} footer={<button className="rs-btn" onClick={close}>Close</button>}>
      <TemplateGallery onPicked={close} />
    </Dialog>
  );
}

/**
 * The start screen: shown over the work area while the project is blank. Not a modal wall: Esc or "Start empty" dismisses it for this
 * session, and "Show this on start" turns it off for good (File > New from template… still opens the gallery).
 */
export function StartScreen() {
  const { io } = useApp();
  // Blank AND untouched: a project you emptied yourself (opened a template, deleted its nodes) has something to undo, and is
  // your work in progress, not a fresh start. Without this the start screen came back the moment the last node was deleted.
  const blank = useEd((s) => s.mode === 'edit' && !s.switching && !!s.activeProject && !s.canUndo && !s.canRedo && isBlankGraph(s.graph, io.registry));
  const dismissed = useSelector(featureStore, (s) => s.startDismissed);
  const app = useApp();
  const [show, setShow] = useState(readPref);
  const [host, setHost] = useState<Element | null>(null);
  useEffect(() => setHost(document.querySelector('.rs-center')), [blank]);
  useEffect(() => {
    if (!blank || dismissed || !show) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('.rs-dlg') && dismissStart();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [blank, dismissed, show]);
  if (!blank || dismissed || !show || !host) return null;
  const setPref = (on: boolean) => {
    setShow(on);
    try {
      localStorage.setItem(PREF_KEY, on ? 'on' : 'off');
    } catch {
      /* ignore */
    }
  };
  return createPortal(
    <div className="rs-start" role="region" aria-label="Start">
      <div className="rs-start__head">
        <h2>Start something</h2>
        <span className="rs-start__spacer" />
        <label className="rs-start__pref"><input type="checkbox" checked={show} onChange={(e) => setPref(e.target.checked)} /> Show this on start</label>
      </div>
      <div className="rs-start__hero">
        <button className="rs-start__big rs-start__big--main" onClick={dismissStart}>
          <Icon name="plus" size={28} />
          <span className="rs-start__bigtitle">Start empty</span>
          <span className="rs-start__bigdesc">A Media In for your clip or picture, wired to an Output. Add nodes in between.</span>
        </button>
        <button className="rs-start__big" onClick={() => void startBare(app)}>
          <Icon name="export" size={28} />
          <span className="rs-start__bigtitle">Only an Output</span>
          <span className="rs-start__bigdesc">Nothing but the Output node: for generators, text, 3D or sound, with no clip to begin from.</span>
        </button>
      </div>
      <p className="rs-start__beta" role="note">
        <span className="rs-start__betatag">{BETA.badge}</span> {BETA.short} {BETA.ask}{' '}
        <a href={bugReportUrl()} target="_blank" rel="noopener noreferrer">Report a bug</a>
      </p>
      <p className="rs-start__community">Want to help shape RSMPS? <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer">Join the Discord</a></p>
      <Actions />
      <Recent />
      <TemplateGallery />
    </div>,
    host,
  );
}
