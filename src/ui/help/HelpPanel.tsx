import { useEffect, useMemo, useRef } from 'react';
import { buildHandbook, resolveTopic, searchHandbook, type Handbook, type HbItem, type HbPage, type HbSection } from '../../help/handbook';
import { TEMPLATES } from '../../io/templates';
import { Icon } from '../components/Icon';
import { Sheet } from '../responsive/Sheet';
import { useViewport } from '../responsive/viewport';
import { useApp } from '../store/context';
import { useSelector } from '../store/createStore';
import { openTemplate } from '../start/StartScreen';
import { useOverlay } from '../lib/overlay';
import { closeHelp, helpBack, helpStore, setHelpQuery, showHelp } from './helpStore';
import { onOpenHelp } from './openHelp';
import './help.css';

let cached: { reg: unknown; n: number; hb: Handbook } | null = null;
/** The handbook for this registry (rebuilt when plugins add nodes). */
function useHandbook(): Handbook {
  const { io } = useApp();
  const n = io.registry.list().length;
  if (!cached || cached.reg !== io.registry || cached.n !== n) cached = { reg: io.registry, n, hb: buildHandbook(io.registry, TEMPLATES) };
  return cached.hb;
}

function Rows({ items, hb }: { items: HbItem[]; hb: Handbook }) {
  return (
    <ul className="rs-help__rows">
      {items.map((it, i) => (
        <li key={i} id={it.anchor ? `hb-${it.anchor}` : undefined} className="rs-help__row" data-anchor={it.anchor}>
          {it.link && hb.get(it.link) ? (
            <button className="rs-help__link" onClick={() => showHelp(it.link!)}>{it.name}</button>
          ) : (
            <b>{it.name}</b>
          )}
          {it.tag && <span className={`rs-help__tag is-${it.tag}`}>{it.tag}</span>}
          <span className="rs-help__rowtext">{it.text}</span>
        </li>
      ))}
    </ul>
  );
}

function Section({ s, hb, app, fold }: { s: HbSection; hb: Handbook; app: ReturnType<typeof useApp>; fold: boolean }) {
  const many = fold || (s.links?.length ?? 0) > 12 || (s.items?.length ?? 0) > 25;
  const body = (
    <>
      {s.text?.map((t, i) => <p key={i} className="rs-help__p">{t}</p>)}
      {s.steps && <ol className="rs-help__steps">{s.steps.map((t, i) => <li key={i}>{t}</li>)}</ol>}
      {s.items && <Rows items={s.items} hb={hb} />}
      {s.links && (
        <div className="rs-help__chips">
          {s.links.map((l) => <button key={l.id} className="rs-help__chip" onClick={() => showHelp(l.id)}>{l.label}</button>)}
        </div>
      )}
      {s.templates?.map((t) => (
        <div key={t.id} className="rs-help__tpl">
          <div><b>{t.title}</b><div className="rs-help__rowtext">{t.description}</div></div>
          <button className="rs-btn" onClick={() => { const tpl = TEMPLATES.find((x) => x.id === t.id); if (tpl) { void openTemplate(app, tpl); closeHelp(); } }}>Open</button>
        </div>
      ))}
    </>
  );
  return many ? (
    <details className="rs-help__sec"><summary>{s.heading}</summary>{body}</details>
  ) : (
    <section className="rs-help__sec"><h3>{s.heading}</h3>{body}</section>
  );
}

function PageView({ page, hb, anchor }: { page: HbPage; hb: Handbook; anchor: string | null }) {
  const app = useApp();
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = top.current;
    if (!root) return;
    const el = anchor ? root.querySelector<HTMLElement>(`[data-anchor="${anchor}"]`) : null;
    if (el) {
      el.scrollIntoView({ block: 'center' });
      el.classList.add('is-flash');
      const t = window.setTimeout(() => el.classList.remove('is-flash'), 1800);
      return () => window.clearTimeout(t);
    }
    root.closest<HTMLElement>('.rs-help__body')?.scrollTo({ top: 0 });
  }, [page.id, anchor]);
  return (
    <div ref={top} className="rs-help__page" data-page={page.id}>
      <div className="rs-help__kicker">{page.kicker}</div>
      <h2 className="rs-help__title">{page.title}</h2>
      <p className="rs-help__summary">{page.summary}</p>
      {page.sections.map((s, i) => <Section key={`${page.id}:${i}`} s={s} hb={hb} app={app} fold={page.kind === 'index' && !!s.items} />)}
    </div>
  );
}

function HelpBody() {
  const hb = useHandbook();
  const st = useSelector(helpStore, (s) => s);
  const results = useMemo(() => (st.query.trim() ? searchHandbook(hb, st.query) : null), [hb, st.query]);
  const page = hb.get(st.page) ?? hb.get('index')!;
  return (
    <div className="rs-help__inner">
      <div className="rs-help__bar">
        <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={helpBack} disabled={!st.back.length} aria-label="Back" title="Back"><Icon name="chevronLeft" size={16} /></button>
        <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => showHelp('index')} aria-label="Handbook index" title="Handbook index"><Icon name="help" size={16} /></button>
        <input className="rs-help__search" type="search" value={st.query} placeholder="Search: blur, sound, glow…" aria-label="Search the handbook" onChange={(e) => setHelpQuery(e.target.value)} />
      </div>
      <div className="rs-help__body" data-pane-scroll>
        {results ? (
          results.length ? (
            <ul className="rs-help__rows" aria-label="Search results">
              {results.map((p) => (
                <li key={p.id} className="rs-help__row">
                  <button className="rs-help__link" onClick={() => showHelp(p.id)}>{p.title}</button>
                  <span className="rs-help__tag">{p.kicker}</span>
                  <span className="rs-help__rowtext">{p.summary.length > 120 ? `${p.summary.slice(0, 117)}…` : p.summary}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rs-help__p">Nothing matches "{st.query}". Try a simpler word, such as what the effect looks like.</p>
          )
        ) : (
          <PageView page={page} hb={hb} anchor={st.anchor} />
        )}
      </div>
    </div>
  );
}

/** The Help panel: a side panel on a desktop, a sheet on a phone or tablet. It opens on "What's this?" from the context menus and on File > Help > Node handbook. */
export function HelpPanel() {
  const hb = useHandbook();
  const open = useSelector(helpStore, (s) => s.open);
  const vp = useViewport();
  useEffect(() => {
    onOpenHelp((t) => {
      const r = resolveTopic(hb, t);
      showHelp(r.id, r.anchor ?? null);
    });
    return () => onOpenHelp(null);
  }, [hb]);
  if (!open) return null;
  return vp.cls === 'desktop' ? (
    <DesktopPanel />
  ) : (
    <Sheet title="Help" tall onClose={closeHelp} className="rs-help__sheet"><HelpBody /></Sheet>
  );
}

function DesktopPanel() {
  useOverlay(closeHelp);
  return (
    <aside className="rs-help" role="complementary" aria-label="Help" data-testid="help-panel">
      <header className="rs-help__head">
        <span className="rs-help__h">Help</span>
        <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={closeHelp} aria-label="Close help" title="Close"><Icon name="close" size={16} /></button>
      </header>
      <HelpBody />
    </aside>
  );
}
