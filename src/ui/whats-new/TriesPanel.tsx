import { useEffect, useMemo, useRef, useState } from 'react';
import { buildTryProject, whatsNewTitle } from '../../io/whats-new';
import type { WhatsNewInfo } from '../../io/whats-new/types';
import { frameRects } from '../lib/geometry';
import { gpuDescription } from '../lib/bugReport';
import { Icon } from '../components/Icon';
import { Sheet } from '../responsive/Sheet';
import { showTab } from '../responsive/shellStore';
import { useViewport } from '../responsive/viewport';
import { useApp, useEd } from '../store/context';
import { createStore, useSelector } from '../store/createStore';
import { downloadText } from '../dialogs/GroupDialogs';
import { resultsIssueUrl, resultsReport, countResults, copyWithin } from './issue';
import { APP_VERSION } from './open';
import { buildBundle, bundleFileName, bundleHasProjects } from './bundle';
import { commentTry, flushResults, loadResults, markTry, refreshSnapshot, resultsStore, triedCount, type Results } from './results';
import { expandTries, foldTries, setCurrentTry, triesPanel } from './panelStore';
import './whatsnew.css';

type Info = WhatsNewInfo['tries'][number];

const WHERE: Record<string, string> = { 'desktop-app': 'Desktop app only', computer: 'Computer only', phone: 'Phone', 'chrome-or-desktop-app': 'Chrome or desktop app' };

const EMPTY: Results = {};
/** The results for this project's version, loaded when the project opens. */
export function useTryResults(version: string | undefined): Results {
  useEffect(() => {
    if (version && resultsStore.get().version !== version) resultsStore.set({ version, results: loadResults(version) });
  }, [version]);
  return useSelector(resultsStore, (s) => (version && s.version === version ? s.results : EMPTY));
}

/**
 * Go to a try: the graph holds only the try being looked at (its nodes, its wires and one Output), so switching replaces the graph
 * with that try's own freshly built nodes (one step; edits made inside the old try are not kept, and Undo does not go back to it).
 * Then its frame is selected, the Output is shown in the viewer and the graph is brought to it.
 */
export function showTry(app: ReturnType<typeof useApp>, t: Info): void {
  const { ed, io, graphCtl } = app;
  const wn = ed.state.graph.whatsNew;
  if (wn && wn.single !== t.id) {
    if (wn.single) refreshSnapshot(wn.single, ed.state.graph);
    const g = buildTryProject(wn.version, t.id, io.registry);
    ed.loadGraph({ ...g, name: ed.state.graph.name });
  }
  ed.selectFrame(t.frame);
  if (t.focus && ed.state.graph.nodes.some((n) => n.id === t.focus)) {
    ed.setViewed(t.focus);
    if (io.registry.get(ed.state.graph.nodes.find((n) => n.id === t.focus)?.type ?? '')?.category === 'output') ed.setActiveOutput(t.focus);
  }
  const r = frameRects({ nodes: ed.state.level.nodes, edges: [], frames: ed.state.level.frames } as never, io.registry).get(t.frame);
  if (r) {
    graphCtl.needsFit = false;
    graphCtl.fitView = null;
    graphCtl.fit(r, 1);
  }
}

/** Open a try in the panel (used by the frame heads): selects it in the list and unfolds the panel. */
export function openTry(id: string): void {
  triesPanel.set((s) => ({ ...s, current: id, expanded: true }));
}

function useGpu(): string {
  const [gpu, setGpu] = useState('unknown');
  useEffect(() => {
    void gpuDescription().then(setGpu);
  }, []);
  return gpu;
}

function TryCard({ t, n, total, results, wn, onNext, compact }: { t: Info; n: number; total: number; results: Results; wn: WhatsNewInfo; onNext: () => void; compact: boolean }) {
  const app = useApp();
  const rec = results[t.id];
  const [comment, setComment] = useState(rec?.comment ?? '');
  const [showComment, setShowComment] = useState(!!rec?.comment || rec?.result === 'broken' || rec?.result === 'idea');
  useEffect(() => {
    if (rec?.result === 'broken' || rec?.result === 'idea') setShowComment(true);
  }, [rec?.result]);
  const release = wn.mode === 'release';
  useEffect(() => flushResults, []);
  const show = () => {
    showTry(app, t);
    if (compact) {
      foldTries();
      showTab('graph');
    }
  };
  const copyPicture = async () => {
    const { ed, io } = app;
    try {
      const blob = await io.player.snapshot();
      if (!blob) {
        ed.toast('There is no picture in the viewer yet. Press play or view a node first.', 'error');
        return;
      }
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        ed.toast('Picture copied. Paste it into the GitHub page.', 'ok');
      } catch {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `rsmps-${t.id}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        ed.toast(`Your browser would not copy it, so the picture was saved as rsmps-${t.id}.png. Attach it on the GitHub page.`, 'info');
      }
    } catch {
      ed.toast('Could not take a picture of the viewer.', 'error');
    }
  };
  return (
    <div className="rs-try is-open" data-try={t.id}>
      <div className="rs-try__top">
        <button className="rs-try__title" onClick={show} title="Show me: go to this try on the graph">
          <span className="rs-try__n">{n}</span> {t.title}
        </button>
        {t.where && <span className="rs-try__where">{WHERE[t.where] ?? t.where}</span>}
      </div>
      <ol className="rs-try__steps">{t.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
      <p className="rs-try__expect"><b>You should see:</b> {t.expect}</p>
      <div className="rs-try__btns">
        <button className="rs-btn rs-try__show" onClick={show}><Icon name="layout" size={14} /> Show me</button>
        <div className="rs-try__choices" role="group" aria-label="Your result">
        <button className={`rs-btn rs-try__ok${rec?.result === 'works' ? ' is-on' : ''}`} aria-pressed={rec?.result === 'works'} onClick={() => markTry(t.id, 'works')}>
          <Icon name="check" size={14} /> {release ? 'Nice' : 'Works'}
        </button>
        <button className={`rs-btn rs-try__bad${rec?.result === 'broken' ? ' is-on' : ''}`} aria-pressed={rec?.result === 'broken'} onClick={() => markTry(t.id, 'broken', app.ed.state.graph)}>
          <Icon name="close" size={14} /> {release ? 'Not right' : 'Broken'}
        </button>
        <button className={`rs-btn rs-try__idea${rec?.result === 'idea' ? ' is-on' : ''}`} aria-pressed={rec?.result === 'idea'} onClick={() => markTry(t.id, 'idea')} title="Suggest something: what would you like this to do?">
          <Icon name="diamond" size={14} /> Idea
        </button>
        </div>
      </div>
      {showComment ? (
        <textarea className="rs-try__comment" rows={2} value={comment} placeholder={rec?.result === 'idea' ? 'What would you like? (optional)' : 'What happened? (optional)'} aria-label="Your comment" onChange={(e) => { setComment(e.target.value); commentTry(t.id, e.target.value); }} onBlur={() => { commentTry(t.id, comment, app.ed.state.graph); flushResults(); }} />
      ) : (
        <button className="rs-try__addnote" onClick={() => setShowComment(true)}>Add a note</button>
      )}
      {rec?.result === 'broken' && rec.project && <p className="rs-try__expect">Your test project is saved with this result. Send results puts it in a file to drag into the GitHub page.</p>}
      {rec?.result === 'broken' && (
        <button className="rs-btn rs-try__pic" onClick={() => void copyPicture()}><Icon name="copy" size={14} /> Copy a picture of the viewer</button>
      )}
      {n < total && <button className="rs-btn rs-btn--ghost rs-try__next" onClick={onNext}>Next <Icon name="chevronRight" size={14} /></button>}
    </div>
  );
}

function Row({ t, n, results, onPick }: { t: Info; n: number; results: Results; onPick: () => void }) {
  const r = results[t.id]?.result;
  return (
    <button className="rs-try__row" onClick={onPick} data-try-row={t.id}>
      <span className="rs-try__n">{n}</span>
      <span className="rs-try__rowtitle">{t.title}</span>
      <span className={`rs-try__mark${r ? ` is-${r}` : ''}`} aria-label={r === 'works' ? 'Works' : r === 'broken' ? 'Broken' : r === 'idea' ? 'Idea' : 'Not tried yet'}>{r === 'works' ? '✓' : r === 'broken' ? '✕' : r === 'idea' ? '◆' : ''}</span>
    </button>
  );
}

/** What was sent last. Kept outside the panel, so it is still there after the sheet was closed. */
const sendNotice = createStore<{ sent: { version: string; copied: boolean; file?: string } | null }>({ sent: null });
const setCopied = (copied: boolean) => sendNotice.set((s) => (s.sent ? { sent: { ...s.sent, copied } } : s));

/** Under the send bar after Send: a way to paste, open or share the results when GitHub's page did not take them. */
function SentNotice({ copied, url, report, title }: { copied: boolean; url: string; report: string; title: string }) {
  const app = useApp();
  const copy = async () => {
    flushResults();
    const ok = await copyWithin(report, 400, () => setCopied(true));
    setCopied(ok);
    if (ok) app.ed.toast('Results copied.', 'ok');
  };
  const share = async () => {
    flushResults();
    try {
      await navigator.share({ title, text: report });
    } catch (e) {
      if ((e as Error | undefined)?.name !== 'AbortError') app.ed.toast('Could not share the results.', 'error');
    }
  };
  return (
    <div className="rs-sent" role="status">
      <div className="rs-sent__top">
        <p className="rs-sent__text">{copied ? 'Your results are copied. If the GitHub box is empty or shows old text, clear it and paste.' : 'Your results could not be copied. Press Copy results, or select the text below.'}</p>
        <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => sendNotice.set({ sent: null })} aria-label="Close"><Icon name="close" size={14} /></button>
      </div>
      <div className="rs-sent__btns">
        <button className="rs-btn" onClick={() => void copy()}>Copy results</button>
        <a className="rs-btn" href={url} target="_blank" rel="noopener" onClick={flushResults}>Open GitHub</a>
        {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && <button className="rs-btn" onClick={() => void share()}>Share</button>}
      </div>
      {!copied && <textarea className="rs-try__comment" rows={4} readOnly value={report} aria-label="Your results" onFocus={(e) => e.target.select()} />}
    </div>
  );
}

function Body({ wn, compact }: { wn: WhatsNewInfo; compact: boolean }) {
  const app = useApp();
  const results = useTryResults(wn.version);
  const current = useSelector(triesPanel, (s) => s.current);
  const gpu = useGpu();
  const ids = wn.tries.map((t) => t.id);
  const tried = triedCount(results, ids);
  const release = wn.mode === 'release';
  const groups = useMemo(() => {
    const out: { version: string; items: { t: Info; n: number }[] }[] = [];
    wn.tries.forEach((t, i) => {
      let g = out.find((x) => x.version === t.version);
      if (!g) out.push((g = { version: t.version, items: [] }));
      g.items.push({ t, n: i + 1 });
    });
    return out;
  }, [wn]);
  const cur = wn.tries.find((t) => t.id === current) ?? wn.tries.find((t) => !results[t.id]?.result) ?? wn.tries[0];
  const next = () => {
    const i = wn.tries.findIndex((t) => t.id === cur?.id);
    const order = [...wn.tries.slice(i + 1), ...wn.tries.slice(0, i)];
    const n = order.find((t) => !results[t.id]?.result) ?? order[0];
    if (n) {
      setCurrentTry(n.id);
      showTry(app, n);
    }
  };
  const [saveFile, setSaveFile] = useState(false);
  const sent = useSelector(sendNotice, (s) => s.sent);
  const ua = typeof navigator === 'undefined' ? 'unknown' : navigator.userAgent;
  const message = (r: Results, file?: string) => ({
    url: resultsIssueUrl(wn.version, wn.tries, r, gpu, ua, file, APP_VERSION),
    report: resultsReport(wn.version, wn.tries, r, gpu, ua, file, APP_VERSION),
  });
  const send = async () => {
    flushResults();
    const latest = resultsStore.get().version === wn.version ? resultsStore.get().results : results;
    const c = countResults(wn.tries, latest);
    if (!c.works && !c.broken && !c.idea && !c.note) {
      app.ed.toast('Mark a try or write a note first.', 'info');
      return;
    }
    // The results go into the issue itself. The file with the test projects is optional (a phone cannot attach it to GitHub).
    let file: string | undefined;
    if (saveFile) {
      const bundle = buildBundle(wn.version, wn.tries, latest, gpu, ua, app.ed.state.graph);
      file = bundleFileName(wn.version);
      downloadText(file, JSON.stringify(bundle));
      app.ed.toast(`Saved ${file} to your Downloads.`, 'info');
    }
    const { url, report } = message(latest, file);
    // GitHub's phone page can ignore the filled-in text, so the full report is copied too.
    const copied = await copyWithin(report, 400, () => setCopied(true));
    // The notice first: a phone may freeze this page as soon as the new one opens.
    sendNotice.set({ sent: { version: wn.version, copied, file } });
    window.open(url, '_blank', 'noopener');
  };
  const notice = sent && sent.version === wn.version ? { ...message(results, sent.file), copied: sent.copied } : null;
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bodyRef.current?.querySelector('.rs-try.is-open')?.scrollIntoView({ block: 'nearest' });
  }, [cur?.id]);
  return (
    <div className="rs-tries__inner">
      <div className="rs-tries__bar">
        <div className="rs-tries__progress">
          <b>{tried} of {wn.tries.length} tried</b>
          <span className="rs-tries__meter" aria-hidden="true"><span style={{ width: `${wn.tries.length ? (100 * tried) / wn.tries.length : 0}%` }} /></span>
        </div>
        <button className="rs-btn rs-btn--primary" onClick={() => void send()} title="Opens a GitHub page with your results filled in. Nothing is sent until you press Submit there.">{release ? 'Tell us what you think' : 'Send results'}</button>
        <label className="rs-tries__file"><input type="checkbox" checked={saveFile} onChange={(e) => setSaveFile(e.target.checked)} /> Also save the full results file</label>
      </div>
      {notice && <SentNotice {...notice} title={`Test results ${wn.version}`} />}
      <div className="rs-tries__list" ref={bodyRef} data-pane-scroll>
        {groups.map((g, gi) => {
          const body = g.items.map(({ t, n }) => (t.id === cur?.id ? <TryCard key={t.id} t={t} n={n} total={wn.tries.length} results={results} wn={wn} onNext={next} compact={compact} /> : <Row key={t.id} t={t} n={n} results={results} onPick={() => { setCurrentTry(t.id); showTry(app, t); }} />));
          const only = groups.length === 1;
          if (only) return <div key={g.version} className="rs-tries__group">{body}</div>;
          const open = release || gi === 0 || g.items.some((x) => x.t.id === cur?.id);
          return (
            <details key={g.version} className="rs-tries__group" open={open}>
              <summary>{gi === 0 && !release ? `New in this beta (${g.version})` : release ? g.version : `Earlier: ${g.version}`}</summary>
              {body}
            </details>
          );
        })}
      </div>
    </div>
  );
}

/** The Tries panel: shown whenever the open project carries a "what's new" list. Side panel on desktop; sheet plus one-line bar on a phone. */
export function TriesPanel() {
  const app = useApp();
  const wn = useEd((s) => s.graph.whatsNew);
  const project = useEd((s) => s.activeProject);
  const expanded = useSelector(triesPanel, (s) => s.expanded);
  const current = useSelector(triesPanel, (s) => s.current);
  const vp = useViewport();
  const has = !!wn && wn.tries.length > 0;
  // A project with a try list opens its panel; another project starts the panel fresh.
  useEffect(() => {
    if (!has) return;
    if (triesPanel.get().project !== project) {
      const r = loadResults(wn!.version);
      const first = wn!.tries.find((t) => t.id === wn!.single) ?? wn!.tries.find((t) => !r[t.id]?.result) ?? wn!.tries[0];
      triesPanel.set({ expanded: true, current: first?.id ?? null, project });
    }
  }, [has, project, wn]);
  const results = useTryResults(wn?.version);
  const docked = has && vp.cls === 'desktop' && expanded;
  useEffect(() => {
    document.body.classList.toggle('rs-has-tries', docked);
    return () => document.body.classList.remove('rs-has-tries');
  }, [docked]);
  if (!has || !wn) return null;
  const title = whatsNewTitle(wn.version);
  const cur = wn.tries.find((t) => t.id === current) ?? wn.tries[0]!;
  const idx = wn.tries.findIndex((t) => t.id === cur.id);
  if (vp.cls !== 'desktop') {
    return (
      <>
        {!expanded && (
          <div className="rs-tries__minbar" role="region" aria-label={title}>
            <button className="rs-tries__minmain" onClick={expandTries}>
              <span className="rs-tries__mintext">Try {idx + 1} of {wn.tries.length}: {cur.title}</span>
              <Icon name="chevronUp" size={16} />
            </button>
            <button className={`rs-btn rs-try__ok${results[cur.id]?.result === 'works' ? ' is-on' : ''}`} onClick={() => markTry(cur.id, 'works')} aria-label="Works">{wn.mode === 'release' ? 'Nice' : 'Works'}</button>
            <button className={`rs-btn rs-try__bad${results[cur.id]?.result === 'broken' ? ' is-on' : ''}`} onClick={() => { markTry(cur.id, 'broken', app.ed.state.graph); expandTries(); }} aria-label="Broken">{wn.mode === 'release' ? 'Not right' : 'Broken'}</button>
            <button className={`rs-btn rs-try__idea${results[cur.id]?.result === 'idea' ? ' is-on' : ''}`} onClick={() => { markTry(cur.id, 'idea'); expandTries(); }} aria-label="Idea">Idea</button>
          </div>
        )}
        {expanded && (
          <Sheet title={title} tall onClose={foldTries} className="rs-tries__sheet">
            <Body wn={wn} compact />
          </Sheet>
        )}
      </>
    );
  }
  return expanded ? (
    <aside className="rs-tries" role="complementary" aria-label={title} data-testid="tries-panel">
      <header className="rs-tries__head">
        <span className="rs-tries__h">{title}</span>
        <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={foldTries} aria-label="Fold the list away" title="Fold away (reopen from the button at the bottom right)"><Icon name="chevronDown" size={16} /></button>
      </header>
      <Body wn={wn} compact={false} />
    </aside>
  ) : (
    <button className="rs-tries__pill" onClick={expandTries}><Icon name="check" size={14} /> {title}: {triedCount(results, wn.tries.map((t) => t.id))} of {wn.tries.length} tried <Icon name="chevronUp" size={14} /></button>
  );
}
