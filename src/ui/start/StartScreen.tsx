import { withCurrentEdition } from '../../io/project-upgrade';
import { BETA } from '../aboutCopy';
import { bugReportUrl } from '../lib/bugReport';
import { useEffect, useRef, useState } from 'react';
import type { OpenProject } from '../../io/api';
import type { GraphDoc } from '../../engine/types';
import { NEEDS_TEXT, availableTemplates, emptyGameGraph, starterGameGraph, isBlankGraph, templateGraph, templateTab, templateTabs, type Template, type TemplateTab } from '../../io/templates';
import { Icon } from '../components/Icon';
import { usePluginHost } from '../plugins/hooks';
import { makePluginEditor } from '../plugins/runtime';
import { parseGraph } from '../../io/projects';
import { Dialog } from '../dialogs/Dialog';
import { useSelector } from '../store/createStore';
import { useApp, useEd } from '../store/context';
import { dismissStart, featureStore, openFeature } from '../store/features';
import { importSharedFile } from '../share/ShareDialogs';
import { safetyStore } from '../safety';
import { templateThumb } from './thumbs';
import { readStartScreenPref, saveStartScreenPref } from './startOpen';
import { NumberField } from '../components/NumberField';
import { TextField } from '../components/fields';
import { SizePresetRow, WorkModeSection } from '../inspector/ProjectSettings';
import { useViewport } from '../responsive/viewport';
import { showTab } from '../responsive/shellStore';
import { DISCORD_URL } from '../../io/update-links';
import scanExample1 from '../../../docs/screenshots/scan-example-1.webp';
import scanExample2 from '../../../docs/screenshots/scan-example-2.webp';
import { pluginHost } from '../../io/plugin-host';
import { APP_VERSION, hasWhatsNew, isBetaBuild, openWhatsNew, whatsNewLabel, whatsNewSummary } from '../whats-new/open';
import '../whats-new/whatsnew.css';
import './start.css';

export { readStartScreenPref, saveStartScreenPref };

/** Open a template in a new tab; a project that is still blank is closed afterwards so a fresh start does not leave an empty tab behind. */
export async function openTemplate(app: ReturnType<typeof useApp>, t: Template): Promise<void> {
  const { ed, io } = app;
  const before = ed.state.activeProject;
  const blank = !!before && isBlankGraph(ed.state.graph, io.registry);
  if (t.build) {
    // a plugin pack builds this one with the editor: a fresh blank project, then the pack adds and wires its nodes (it can be undone like any edit)
    await ed.newProjectTab(withCurrentEdition({ ...templateGraph(t), name: t.title }), 'graph');
    try {
      await t.build(makePluginEditor(ed));
    } catch (err) {
      ed.toast(`${t.title}: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  } else await ed.newProjectTab(t.pack ? parseGraph(templateGraph(t)) : templateGraph(t), t.kind === 'game' ? 'game' : 'graph');
  if (blank && before && ed.state.activeProject !== before) await ed.closeTab(before, true, false).catch(() => undefined);
  if (t.view && ed.state.graph.nodes.some((n) => n.id === t.view)) {
    // a web page template opens as the page itself
    ed.select([t.view]);
    ed.setViewed(t.view);
    if (document.documentElement.dataset.vp === 'phone') showTab('view');
  }
}

/** Start with nothing but an Output node: the project keeps its settings (size, frame rate, length), every other node goes. */
export async function startBare(app: ReturnType<typeof useApp>, opts: { live?: boolean } = {}): Promise<void> {
  const { ed, io } = app;
  const g = ed.state.graph;
  const before = ed.state.activeProject;
  const blank = !!before && isBlankGraph(g, io.registry);
  dismissStart(); // the new project is blank too: without this the start screen would cover it again at once
  await ed.newProjectTab(withCurrentEdition({ schema: 'rsmps/graph', version: 2, name: 'Untitled', project: { ...g.project }, nodes: [{ id: 'out', type: 'image-out', x: 0, y: 0, params: opts.live ? { enabled: false, sendTo: [{ id: 'd1', kind: 'stream', on: true }] } : {} }], edges: [] }));
  if (blank && before && ed.state.activeProject !== before) await ed.closeTab(before, true, false).catch(() => undefined);
  if (opts.live) ed.toast('Add a live picture (Camera In, Screen, Browser Source), wire it to the Output, then press Go live in the player controls.', 'info');
}


function Tile({ t, onOpen }: { t: Template; onOpen: () => void }) {
  const app = useApp();
  const noRender = useSelector(safetyStore, (s) => s.paused);
  // undefined: the picture is on its way; null: there is none (needs media, safe mode, could not render)
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (noRender || t.build) {
      setSrc((p) => p ?? null); // safe mode (or a template a plugin builds with code: no picture): nothing renders, so no thumbnail is asked for
      return;
    }
    let live = true;
    const id = setTimeout(() => void templateThumb(app, t).then((u) => live && setSrc(u)), 400);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [app, t, noRender]);
  const state = src ? 'ready' : src === undefined && !t.needs && !t.build ? 'wait' : 'none';
  return (
    <button className={`rs-tile${state === 'none' ? ' rs-tile--compact' : ''}`} onClick={onOpen} title={t.description}>
      {state !== 'none' && <div className={`rs-tile__img is-${state}`}>{src ? <img src={src} alt="" /> : null}</div>}
      <div className="rs-tile__title">{t.title}</div>
      <div className="rs-tile__desc">{t.description}</div>
      {t.needs && <div className="rs-tile__needs">{NEEDS_TEXT[t.needs]}</div>}
    </button>
  );
}

/** The "Test this beta" / "What's new in 0.8" tab: the project where every new thing sits in a frame, ready to try. */
function WhatsNewPanel({ onPicked }: { onPicked?: () => void }) {
  const app = useApp();
  const { total, tried } = whatsNewSummary();
  const beta = isBetaBuild();
  return (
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
  );
}

const TAB_KEY = 'rsmps.ui.templateTab';
const WHATS_NEW = 'whatsnew';
const RECENT = 'recent';
const PLUGINS = 'plugins';
const readTab = (): string | null => {
  try {
    return localStorage.getItem(TAB_KEY);
  } catch {
    return null;
  }
};

/** Template tiles in tabs (Test this beta first, then Video, Motion & graphics, 3D...), with the two example scans in "Paper & scan". */
export function TemplateGallery({ onPicked, withRecent }: { onPicked?: () => void; withRecent?: boolean }) {
  const app = useApp();
  const { ed, io } = app;
  usePluginHost(); // templates from plugin packs come and go
  const tabs = templateTabs(availableTemplates(io.registry));
  const recent = useRecent();
  const hasRecent = !!withRecent && recent.length > 0;
  const list: { id: string; label: string; count?: number; tab?: (typeof tabs)[number] }[] = [
    ...(hasRecent ? [{ id: RECENT, label: 'Recent' }] : []),
    ...(hasWhatsNew() ? [{ id: WHATS_NEW, label: whatsNewLabel(), count: whatsNewSummary().total }] : []),
    ...tabs.map((t) => ({ id: t.tab as string, label: t.tab as string, tab: t })),
    { id: PLUGINS, label: 'Plugins' },
  ];
  const [picked, setPicked] = useState(readTab);
  const current = list.find((t) => t.id === picked) ?? list[0];
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  if (!current) return null;
  const pick = (id: string) => {
    setPicked(id);
    try {
      localStorage.setItem(TAB_KEY, id);
    } catch {
      /* lasts for this session */
    }
  };
  const onKey = (e: React.KeyboardEvent) => {
    const i = list.findIndex((t) => t.id === current.id);
    const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    const next = list[(to + list.length) % list.length];
    pick(next.id);
    refs.current[next.id]?.focus();
  };
  return (
    <div className="rs-gallery">
      <div className="rs-gtabs" role="tablist" aria-label={withRecent ? 'Recent projects and templates' : 'Templates'} onKeyDown={onKey}>
        {list.map((t) => (
          <button
            key={t.id}
            ref={(el) => { refs.current[t.id] = el; }}
            id={`rs-gtab-${t.id}`}
            role="tab"
            aria-selected={t.id === current.id}
            aria-controls="rs-gtabpanel"
            tabIndex={t.id === current.id ? 0 : -1}
            className={`rs-gtab${t.id === current.id ? ' is-on' : ''}`}
            onClick={() => pick(t.id)}
          >
            {t.label}
            {t.count !== undefined && <span className="rs-gtab__count">{t.count}</span>}
          </button>
        ))}
      </div>
      <div className="rs-gtabpanel" id="rs-gtabpanel" role="tabpanel" aria-labelledby={`rs-gtab-${current.id}`}>
        {current.id === RECENT ? (
          <RecentPanel list={recent} />
        ) : current.id === PLUGINS ? (
          <PluginsPanel onPicked={onPicked} />
        ) : current.id === WHATS_NEW ? (
          <WhatsNewPanel onPicked={onPicked} />
        ) : (
          current.tab && current.tab.groups.map(({ group, items }) => (
            <section className="rs-start__group" key={group}>
              {current.tab!.groups.length > 1 && <h3 className="rs-caps">{group}</h3>}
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
          ))
        )}
      </div>
    </div>
  );
}

/** Everything installed plugin packs add, one group per pack: its pages and its ready-made projects, wherever else they also appear. */
function PluginsPanel({ onPicked }: { onPicked?: () => void }) {
  const app = useApp();
  const { ed, io } = app;
  usePluginHost();
  const templates = availableTemplates(io.registry).filter((t) => t.pack);
  const pages = pluginHost.pages();
  const packs = [...new Set([...templates.map((t) => t.pack!), ...pages.map((p) => p.packId)])];
  return (
    <>
      {packs.map((id) => (
        <section className="rs-start__group" key={id}>
          <h3 className="rs-caps">{pluginHost.info(id)?.name ?? id}</h3>
          <div className="rs-start__grid">
            {templates.filter((t) => t.pack === id).map((t) => <Tile key={t.id} t={t} onOpen={() => { onPicked?.(); void openTemplate(app, t); }} />)}
            {pages.filter((p) => p.packId === id).slice(0, 1).map((p) => (
              <button key={p.id} className="rs-tile rs-tile--compact" onClick={() => { onPicked?.(); dismissStart(); pluginHost.openPage(p.id); }}>
                <div className="rs-tile__title">{p.title}</div>
                <div className="rs-tile__desc">Open it in this project.</div>
              </button>
            ))}
          </div>
        </section>
      ))}
      {!packs.length && <p className="rs-insp__hint">Plugins add nodes, pages and ready-made projects. Installed ones show here.</p>}
      <button className="rs-btn" onClick={() => { onPicked?.(); ed.openDialog('plugins'); }}><Icon name="puzzle" /> Add or manage plugins…</button>
    </>
  );
}

/** "2 hours ago", "Yesterday": plain words for when a project was last changed. */
export function agoText(then: number, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - then) / 60000));
  if (min < 1) return 'Just now';
  if (min < 60) return min === 1 ? '1 minute ago' : `${min} minutes ago`;
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? '1 hour ago' : `${h} hours ago`;
  const d = Math.round(h / 24);
  if (d === 1) return 'Yesterday';
  if (d < 14) return `${d} days ago`;
  if (d < 60) return `${Math.round(d / 7)} weeks ago`;
  return new Date(then).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

type RecentItem = { p: OpenProject; closed: boolean };

/** Your latest projects: the other open ones and the closed ones, newest first. */
function useRecent(): RecentItem[] {
  const { io } = useApp();
  const active = useEd((s) => s.activeProject);
  const [list, setList] = useState<RecentItem[]>([]);
  useEffect(() => {
    let live = true;
    void (async () => {
      const open = (await io.projects.listOpen().catch(() => [])).filter((p) => p.id !== active).map((p) => ({ p, closed: false }));
      const closed = (await io.projects.listClosed().catch(() => [])).map((p) => ({ p, closed: true }));
      if (live) setList([...open, ...closed].sort((a, b) => b.p.updatedAt - a.p.updatedAt).slice(0, 12));
    })();
    return () => {
      live = false;
    };
  }, [io, active]);
  return list;
}

function RecentPanel({ list }: { list: RecentItem[] }) {
  const { ed } = useApp();
  return (
    <div className="rs-start__grid">
      {list.map(({ p, closed }) => (
        <button key={p.id} className={`rs-tile${p.thumbnail ? '' : ' rs-tile--compact'}`} onClick={() => void (closed ? ed.reopenProject(p.id) : ed.switchTo(p.id))}>
          {p.thumbnail && <div className="rs-tile__img is-ready"><img src={p.thumbnail} alt="" /></div>}
          <div className="rs-tile__title">{p.name || 'Untitled'}</div>
          <div className="rs-tile__desc">{agoText(p.updatedAt)}</div>
        </button>
      ))}
    </div>
  );
}

function Actions() {
  const app = useApp();
  const { ed } = app;
  return (
    <div className="rs-start__actions">
      <button className="rs-btn rs-btn--primary" onClick={() => void ed.openFileTab()}><Icon name="open" /> Open file…</button>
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

/** New website: a look to start from. Every one is a whole page with made-up projects; the person's own go into its Project List. */
export function NewWebsiteDialog() {
  const app = useApp();
  const close = () => openFeature(null);
  const sites = availableTemplates(app.io.registry).filter((t) => templateTab(t) === 'Websites');
  return (
    <Dialog title="Start a website" onClose={close} width={760} footer={<button className="rs-btn" onClick={close}>Cancel</button>}>
      <p className="rs-insp__hint">Pick a look. Then put your own projects in, and press Export website.</p>
      <div className="rs-start__grid">
        {sites.map((t) => <Tile key={t.id} t={t} onOpen={() => { close(); void openTemplate(app, t); }} />)}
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

/** Project basics: the few settings worth choosing before anything exists. Same changes as the Inspector's Project settings. */
function ProjectBasics({ collapsible }: { collapsible?: boolean }) {
  const { ed } = useApp();
  const p = useEd((s) => s.graph.project);
  const name = useEd((s) => s.graph.name);
  const [open, setOpen] = useState(!collapsible);
  const summary = `${name || 'Untitled'} · ${p.width} × ${p.height} · ${p.fps} fps · ${p.duration} s`;
  const body = (
    <div className="rs-basics__body">
      <div className="rs-basics__sec">
        <div className="rs-caps">Name</div>
        <TextField large value={name} onChange={(v) => ed.setName(v)} placeholder="Untitled" />
      </div>
      <div className="rs-basics__sec">
        <div className="rs-caps">What this project makes</div>
        <WorkModeSection />
      </div>
      <div className="rs-basics__sec">
        <div className="rs-caps">Size</div>
        <SizePresetRow />
      </div>
      <div className="rs-basics__sec">
        <div className="rs-caps">Time</div>
        <div className="rs-insp__row"><label className="rs-insp__label">Frame rate</label>
          <div className="rs-insp__ctl"><NumberField large value={p.fps} min={1} max={120} integer unit="hz" defaultValue={24} onChange={(v) => ed.setProject({ fps: v })} /></div></div>
        <div className="rs-insp__row"><label className="rs-insp__label">Length</label>
          <div className="rs-insp__ctl"><NumberField large value={p.duration} min={0.1} max={600} step={0.1} unit="s" defaultValue={4} onChange={(v) => ed.setProject({ duration: v })} /></div></div>
      </div>
      <p className="rs-insp__hint">You can change these any time in the Inspector.</p>
    </div>
  );
  if (!collapsible) {
    return (
      <aside className="rs-basics" aria-label="Project basics">
        <h2 className="rs-basics__title">Project basics</h2>
        {body}
      </aside>
    );
  }
  return (
    <section className="rs-basics rs-basics--phone" aria-label="Project basics">
      <button className="rs-basics__toggle" aria-expanded={open} aria-controls="rs-basics-body" onClick={() => setOpen(!open)}>
        <span className="rs-basics__ttext"><span className="rs-caps">Project basics</span><span className="rs-basics__sum">{summary}</span></span>
        <Icon name={open ? 'chevronDown' : 'chevronRight'} size={16} />
      </button>
      {open && <div id="rs-basics-body">{body}</div>}
    </section>
  );
}

/**
 * The start page: replaces the whole work area (no panels, no timeline) while the project is blank, with Project basics beside the
 * ways to begin. Esc or "Start empty" dismisses it for this session, and "Show this on start" turns it off for good
 * (File > New from template… still opens the gallery). App.tsx shows it while useStartOpen() is true.
 */
export function StartScreen() {
  const phone = useViewport().cls === 'phone';
  const app = useApp();
  const [show, setShow] = useState(readStartScreenPref);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('.rs-dlg') && dismissStart();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const setPref = (on: boolean) => {
    setShow(on);
    saveStartScreenPref(on);
  };
  const hero = (
    <section className="rs-start__make" aria-labelledby="rs-start-make">
      <h2 className="rs-start__maketitle" id="rs-start-make">What do you want to make?</h2>
      <div className="rs-start__hero">
        <button className="rs-start__big rs-start__big--main" onClick={dismissStart} title="A Media In for your clip or picture, wired to an Output. Add nodes in between.">
          <Icon name="image" size={phone ? 22 : 28} />
          <span className="rs-start__bigtitle">A video or picture file</span>
          <span className="rs-start__bigdesc">Starts with a Media In for your clip or picture, wired to an Output.</span>
        </button>
        <button className="rs-start__big" onClick={() => void startBare(app, { live: true })} title="An Output, ready for a live show or stream. Add a Camera In, Screen or Browser Source.">
          <Icon name="video" size={phone ? 22 : 28} />
          <span className="rs-start__bigtitle">A live show or stream</span>
          <span className="rs-start__bigdesc">An Output, ready for a camera, screen or web page. Nothing goes out until you press Go live.</span>
        </button>
        <button className="rs-start__big" onClick={() => openFeature('newgame')} title="Pick an empty game or a ready one to change.">
          <Icon name="keyboard" size={phone ? 22 : 28} />
          <span className="rs-start__bigtitle">A game</span>
          <span className="rs-start__bigdesc">Pick an empty game or a ready one to change. You get a Play button.</span>
        </button>
        <button className="rs-start__big" onClick={() => openFeature('newsite')} title="Pick a look for your page and put your own projects in.">
          <Icon name="frame" size={phone ? 22 : 28} />
          <span className="rs-start__bigtitle">A website</span>
          <span className="rs-start__bigdesc">Pick a look and put your own projects in. You export a page anyone can open.</span>
        </button>
        <button className="rs-start__big" onClick={() => void startBare(app)} title="Nothing but an Output: for generators, text, 3D or sound.">
          <Icon name="export" size={phone ? 22 : 28} />
          <span className="rs-start__bigtitle">Just explore</span>
          <span className="rs-start__bigdesc">Empty: nothing but an Output. Add what you like.</span>
        </button>
      </div>
    </section>
  );
  const notes = (
    <>
      <p className="rs-start__beta" role="note" title={`${BETA.short} ${BETA.ask}`}>
        <span className="rs-start__betatag">{BETA.badge}</span> Early version, so things can break.{' '}
        <a href={bugReportUrl()} target="_blank" rel="noopener noreferrer">Report a bug</a>
        <span aria-hidden="true"> · </span>
        <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer">Discord</a>
      </p>
    </>
  );
  const pref = <label className="rs-start__pref"><input type="checkbox" checked={show} onChange={(e) => setPref(e.target.checked)} /> Show this on start</label>;
  return (
    <div className={`rs-start${phone ? ' rs-start--phone' : ''}`} role="region" aria-label="Start">
      {phone && (
        <div className="rs-start__bar">
          <img src={`${import.meta.env.BASE_URL}favicon-32.png`} alt="" width={22} height={22} />
          <strong>RSMPS</strong>
        </div>
      )}
      <div className="rs-start__layout">
        <ProjectBasics collapsible={phone} />
        <div className="rs-start__main">
          {phone ? (
            <>
              {hero}
              <TemplateGallery withRecent />
              <Actions />
              {notes}
              <div className="rs-start__foot">{pref}</div>
            </>
          ) : (
            <>
              <div className="rs-start__head">
                <h2>Start something</h2>
                <span className="rs-start__spacer" />
                {pref}
              </div>
              {hero}
              {notes}
              <Actions />
              <TemplateGallery withRecent />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
