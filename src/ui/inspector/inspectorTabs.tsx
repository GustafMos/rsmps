import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { createStore, useSelector } from '../store/createStore';
import { ActionsPage, sectionsOf, type ActionCtx, type InspectorAction, type InspectorPage } from './inspectorActions';

const KEY = 'rsmps.ui.inspectorTab';
const PAGES: InspectorPage[] = ['settings', 'add', 'physics'];
const LABELS: Record<InspectorPage, string> = { settings: 'Settings', add: 'Do more', physics: 'Physics' };

function load(): InspectorPage {
  try {
    const v = localStorage.getItem(KEY);
    if (v && (PAGES as string[]).includes(v)) return v as InspectorPage;
  } catch { /* no storage: keep it in memory */ }
  return 'settings';
}

/** The page the user last picked. Another node shows it when it has that page, else Settings (the choice itself is kept, like Blender). */
export const inspectorTabStore = createStore<InspectorPage>(load());

export function pickInspectorTab(page: InspectorPage): void {
  inspectorTabStore.set(page);
  try { localStorage.setItem(KEY, page); } catch { /* in memory only */ }
}

/** Which page to show: the remembered one if this node has it, else Settings. */
export function shownPage(remembered: InspectorPage, available: InspectorPage[]): InspectorPage {
  return available.includes(remembered) ? remembered : 'settings';
}

/** The pages with content for these helpers (Settings is always first). */
export function pagesOf(actions: InspectorAction[]): InspectorPage[] {
  return PAGES.filter((p) => p === 'settings' || sectionsOf(actions, p).length > 0);
}

/**
 * The page tabs of a node's inspector. With only Settings to show it renders the settings and nothing else (no tab bar).
 * Does not touch window or document, so it also works in the pop-out panel window.
 */
export function InspectorPages({ ctx, actions, settings }: { ctx: ActionCtx; actions: InspectorAction[]; settings: ReactNode }) {
  const remembered = useSelector(inspectorTabStore, (s) => s);
  const pages = pagesOf(actions);
  const bar = useRef<HTMLDivElement>(null);
  const focusNext = useRef(false);
  const page = shownPage(remembered, pages);
  useEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    bar.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  }, [page]);
  if (pages.length < 2) return <>{settings}</>;
  const count = actions.filter((a) => a.page === 'add').length;
  const onKey = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    focusNext.current = true;
    pickInspectorTab(pages[(pages.indexOf(page) + d + pages.length) % pages.length]);
  };
  return (
    <>
      <div className="rs-insp__tabs" role="tablist" aria-label="Pages of this node" data-page={page} ref={bar} onKeyDown={onKey}>
        {pages.map((p) => (
          <button key={p} role="tab" id={`insp-tab-${p}`} aria-selected={p === page} aria-controls="insp-tabpanel" tabIndex={p === page ? 0 : -1} className={`rs-insp__tab${p === page ? ' is-on' : ''}`} data-insp-tab={p} onClick={() => pickInspectorTab(p)}>
            {LABELS[p]}
            {p === 'add' && count > 0 && <span className="rs-insp__tabcount" aria-label={`${count} helpers`}>{count}</span>}
          </button>
        ))}
      </div>
      <div id="insp-tabpanel" role="tabpanel" aria-labelledby={`insp-tab-${page}`}>
        {page === 'settings' ? settings : <ActionsPage ctx={ctx} actions={actions} page={page} />}
      </div>
    </>
  );
}
